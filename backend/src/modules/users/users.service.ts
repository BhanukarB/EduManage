import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { plainToInstance } from 'class-transformer';
import { RoleType } from '../../utils/enums/roleType';
import { CurrentUserDto, UpdateOwnPhoneDto, UpdatePasswordDto, UpdatePasswordResponseDto } from './dtos/user.dto';
import { Assignment } from "../rbac/access-context";
import { RbacService } from '../rbac/rbac.service';
import { StorageEntityType } from '../storage/enums/storage.enum';
import { StorageService } from '../storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateUserDto, UpdateUserDto, UserDto } from './dtos/user.dto';
import { UsersRepository } from './users.repository';
import { Logger } from '../../logger';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly rbacService: RbacService,
    private readonly storageService: StorageService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async create(userData: CreateUserDto, actorId: string, requestOrgId?: string): Promise<UserDto> {
    try {
      const orgId = requestOrgId ?? userData.orgId ?? null;
      await this.ensureCanManageUsers(actorId, orgId ?? undefined);
      if (userData.profileImage) {
        await this.storageService.verifyUpload({
          objectKey: userData.profileImage,
          entityType: StorageEntityType.USER,
          actorId,
          targetOrgId: orgId,
        });
      }

      const user = await this.usersRepository.create(userData, orgId);
      this.logger.log(`User ${user.id} created by actor ${actorId}`);
      await this.sendWelcomeEmail(user, orgId);
      return this.withProfileImageUrl(user);
    } catch (error) {
      this.logger.error(`Failed to create user by actor ${actorId}`, error);
      throw error;
    }
  }

  async findAll(actorId: string, orgId?: string): Promise<UserDto[]> {
    try {
      await this.ensureCanManageUsers(actorId, orgId);
      const users = await this.usersRepository.findAll(orgId);
      return Promise.all(users.map((user) => this.withProfileImageUrl(user)));
    } catch (error) {
      this.logger.error(`Failed to fetch users for actor ${actorId}`, error);
      throw error;
    }
  }

  async currentAssignments(userId: string): Promise<Assignment[]> {
    try {
      return await this.rbacService.activeAssignments(userId);
    } catch (error) {
      this.logger.error(`Failed to fetch active assignments for user ${userId}`, error);
      throw error;
    }
  }

  async findCurrentUser(userId: string): Promise<CurrentUserDto> {
    try {
      const user = await this.usersRepository.findById(userId);
      const roles = await this.rbacService.getUserRoles(userId, user.orgId ?? undefined);
      const student = roles.some(role => role.name === 'student');
      const branchLevel = roles.some(role => role.roleType === RoleType.BRANCH_LEVEL);
      const [organisationName, membership, guardians, userWithUrl] = await Promise.all([
        user.orgId ? this.usersRepository.organisationName(user.orgId) : null,
        user.orgId ? this.usersRepository.membership(userId, user.orgId, student) : null,
        student ? this.usersRepository.guardians(userId) : undefined,
        this.withProfileImageUrl(user),
      ]);
      const date = membership?.joiningDate;
      // PostgreSQL DATE values arrive at local midnight. Preserve the calendar date.
      const joiningDate = date ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-') : null;

      return plainToInstance(CurrentUserDto, {
        ...userWithUrl, organisationName, joiningDate, guardians,
        branchName: branchLevel ? membership?.branchName ?? null : undefined,
      });
    } catch (error) {
      this.logger.error(`Failed to fetch current user ${userId}`, error);
      throw error;
    }
  }

  async updateOwnProfile(userId: string, data: UpdateOwnPhoneDto): Promise<UpdateOwnPhoneDto> {
    try {
      if (data.phoneNumber === undefined && data.profileImage === undefined) {
        throw new BadRequestException('Provide phoneNumber or profileImage to update.');
      }

      let previousKey: string | null = null;
      const incomingKey = data.profileImage;

      if (incomingKey !== undefined) {
        const existing =
          typeof this.usersRepository.findImageScopeById === 'function'
            ? await this.usersRepository.findImageScopeById(userId)
            : await this.usersRepository.findById(userId);
        previousKey = existing.profileImage ?? null;

        if (incomingKey !== null && incomingKey !== previousKey) {
          await this.storageService.verifyUpload({
            objectKey: incomingKey,
            entityType: StorageEntityType.USER,
            actorId: userId,
            targetEntityId: userId,
            targetOrgId: existing.orgId ?? null,
          });
        }
      }

      const updated = await this.usersRepository.update(userId, {
        ...(data.phoneNumber !== undefined ? { phoneNumber: data.phoneNumber } : {}),
        ...(incomingKey !== undefined ? { profileImage: incomingKey } : {}),
      });

      if (previousKey && incomingKey !== undefined && incomingKey !== previousKey) {
        await this.storageService.deleteIfUnreferenced(previousKey);
      }

      const profileImageUrl = await this.storageService.getPresignedDownloadUrl(updated.profileImage);
      this.logger.log(`Updated profile for user ${userId}`);
      return {
        phoneNumber: updated.phoneNumber ?? undefined,
        profileImage: updated.profileImage ?? null,
        profileImageUrl,
      };
    } catch (error) {
      this.logger.error(`Failed to update profile for user ${userId}`, error);
      throw error;
    }
  }

  async updateOwnPassword(userId: string, data: UpdatePasswordDto): Promise<UpdatePasswordResponseDto> {
    try {
      const existing = await this.usersRepository.findPasswordHashById(userId);
      if (!existing) {
        throw new NotFoundException('User not found');
      }

      const matchesCurrent = await bcrypt.compare(data.currentPassword, existing.passwordHash);
      if (!matchesCurrent) {
        throw new BadRequestException('Current password is incorrect.');
      }

      if (data.currentPassword === data.newPassword) {
        throw new BadRequestException('New password must be different from your current password.');
      }

      const passwordHash = await bcrypt.hash(data.newPassword, 10);
      const updated = await this.usersRepository.updatePasswordHash(userId, passwordHash);
      if (!updated) {
        throw new NotFoundException('User not found');
      }

      this.logger.log(`Updated password for user ${userId}`);
      return {
        updated: true,
        message: 'Your password has been updated successfully.',
      };
    } catch (error) {
      this.logger.error(`Failed to update password for user ${userId}`, error);
      throw error;
    }
  }

  async findById(id: string, actorId: string, orgId?: string): Promise<UserDto> {
    try {
      await this.ensureCanManageUsers(actorId, orgId);
      const user = await this.usersRepository.findById(id, orgId);
      return this.withProfileImageUrl(user);
    } catch (error) {
      this.logger.error(`Failed to find user ${id} by actor ${actorId}`, error);
      throw error;
    }
  }

  async update(id: string, userData: UpdateUserDto, actorId: string, orgId?: string): Promise<UserDto> {
    try {
      await this.ensureCanManageUsers(actorId, orgId);
      let previousKey: string | null = null;
      const incomingKey = userData.profileImage;

      if (incomingKey !== undefined) {
        const existing =
          typeof this.usersRepository.findImageScopeById === 'function'
            ? await this.usersRepository.findImageScopeById(id, orgId)
            : await this.usersRepository.findById(id, orgId);
        previousKey = existing.profileImage ?? null;

        if (incomingKey !== null && incomingKey !== previousKey) {
          await this.storageService.verifyUpload({
            objectKey: incomingKey,
            entityType: StorageEntityType.USER,
            actorId,
            targetEntityId: id,
            targetOrgId: existing.orgId ?? null,
          });
        }
      }

      const updated = await this.usersRepository.update(id, userData, orgId);
      if (previousKey && incomingKey !== undefined && incomingKey !== previousKey) {
        await this.storageService.deleteIfUnreferenced(previousKey);
      }
      this.logger.log(`Updated user ${id} by actor ${actorId}`);
      return this.withProfileImageUrl(updated);
    } catch (error) {
      this.logger.error(`Failed to update user ${id} by actor ${actorId}`, error);
      throw error;
    }
  }

  private async withProfileImageUrl(user: UserDto): Promise<UserDto> {
    const profileImageUrl = await this.storageService.getPresignedDownloadUrl(user.profileImage);
    return {
      ...user,
      profileImage: user.profileImage ?? null,
      profileImageUrl,
    };
  }

  private async ensureCanManageUsers(actorId: string, orgId?: string): Promise<void> {
    try {
      if (await this.rbacService.userHasRole(actorId, 'super_admin')) return;
      if (orgId && await this.rbacService.userHasRole(actorId, 'org_admin', orgId)) return;
      throw new ForbiddenException('Only a super_admin or the organisation’s org_admin can manage users');
    } catch (error) {
      this.logger.error(`Permission check failed for actor ${actorId}`, error);
      throw error;
    }
  }

  private async sendWelcomeEmail(user: UserDto, orgId: string | null): Promise<void> {
    if (!this.notificationsService || !user.emailId || !orgId) {
      return;
    }
    try {
      const displayName = [user.firstName, user.middleName, user.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();
      await this.notificationsService.sendUserVerificationEmail({
        userId: user.id,
        orgId,
        name: displayName || 'User',
        emailId: user.emailId,
      });
    } catch (error) {
      this.logger.warn(
        `Verification email failed for user ${user.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
