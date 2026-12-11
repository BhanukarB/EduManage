import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { config } from './config';
import { RbacRepository, type RoleAssignment } from './rbac.repository';

export type PaymentActorRole =
  'super_admin' | 'org_admin' | 'branch_manager' | 'student' | 'guardian';

export interface Actor {
  userId: string;
  roleId: string;
  roleName: string;
  roleType: number;
  organisationId: string;
  branchId: string | null;
  permissions: string[];
}

export interface AuthenticatedRequest extends Request {
  actor: Actor;
}

export const ROLES_METADATA_KEY = 'payment-roles';

export const RequireRoles = (
  ...roles: PaymentActorRole[]
): MethodDecorator & ClassDecorator => SetMetadata(ROLES_METADATA_KEY, roles);

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().actor,
);

export function isStaffActor(actor: Actor): boolean {
  return ['super_admin', 'org_admin', 'branch_manager'].includes(
    actor.roleName,
  );
}

export function assertBranchAccess(actor: Actor, branchId: string): void {
  if (actor.branchId && actor.branchId !== branchId) {
    throw new ForbiddenException('Branch is outside your active scope');
  }
}

export async function resolveAllowedStudentIds(
  actor: Actor,
  rbac: RbacRepository,
  requestedStudentId?: string,
): Promise<string[] | undefined> {
  if (isStaffActor(actor)) {
    return undefined;
  }
  let allowed: string[] = [];
  if (actor.roleName === 'student') {
    allowed = [actor.userId];
  } else if (actor.roleName === 'guardian') {
    allowed = await rbac.getGuardianStudentIds(actor.userId);
  } else {
    throw new ForbiddenException('Role cannot access this resource');
  }

  if (requestedStudentId && !allowed.includes(requestedStudentId)) {
    throw new ForbiddenException('You cannot access this student');
  }
  return allowed;
}

function parseScopeHeader(
  raw: string | string[] | undefined,
): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !isUUID(raw)) {
    throw new BadRequestException('Scope IDs must be UUIDs');
  }
  return raw;
}

function selectAssignment(
  assignments: RoleAssignment[],
  roleId?: string,
  orgId?: string,
  branchId?: string,
): RoleAssignment {
  if (!roleId && new Set(assignments.map((row) => row.roleId)).size > 1) {
    throw new BadRequestException('Select an acting role');
  }
  const matches = assignments.filter(
    (row) =>
      (!roleId || roleId === row.roleId) &&
      (!orgId || !row.orgId || orgId === row.orgId) &&
      (!branchId || !row.branchId || branchId === row.branchId),
  );
  if (matches.length === 0) {
    throw new ForbiddenException('This role and scope are unavailable');
  }
  if (matches.length !== 1) {
    throw new BadRequestException('Select an organisation and branch');
  }
  return matches[0];
}

@Injectable()
export class PaymentAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbac: RbacRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) {
      throw new UnauthorizedException('Bearer token is required');
    }
    if (!config.JWT_SECRET) {
      throw new ServiceUnavailableException('JWT_SECRET is not configured');
    }

    let decoded: JwtPayload;
    try {
      const verified = jwt.verify(token, config.JWT_SECRET);
      if (typeof verified === 'string') {
        throw new UnauthorizedException('Invalid token');
      }
      decoded = verified;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }

    if (typeof decoded.uid !== 'string' || !isUUID(decoded.uid)) {
      throw new UnauthorizedException('Invalid user');
    }

    const roleId = parseScopeHeader(req.headers['x-active-role-id']);
    const orgId = parseScopeHeader(req.headers['x-active-org-id']);
    const branchId = parseScopeHeader(req.headers['x-active-branch-id']);

    const assignments = await this.rbac.getActiveAssignments(decoded.uid);
    const assignment = selectAssignment(assignments, roleId, orgId, branchId);

    const effectiveOrgId = orgId ?? assignment.orgId;
    if (!effectiveOrgId) {
      throw new BadRequestException('Select an organisation');
    }

    const effectiveBranchId = branchId ?? assignment.branchId;
    const [branchOk, permissions] = await Promise.all([
      effectiveBranchId
        ? this.rbac.branchBelongsToOrg(effectiveBranchId, effectiveOrgId)
        : Promise.resolve(true),
      this.rbac.getRolePermissionNames(assignment.roleId),
    ]);

    if (!branchOk) {
      throw new ForbiddenException(
        'Branch is outside the selected organisation',
      );
    }

    const allowedRoles = this.reflector.getAllAndOverride<
      PaymentActorRole[] | undefined
    >(ROLES_METADATA_KEY, [context.getHandler(), context.getClass()]);

    if (
      allowedRoles &&
      allowedRoles.length > 0 &&
      !allowedRoles.includes(assignment.name as PaymentActorRole)
    ) {
      throw new ForbiddenException('Insufficient role permissions');
    }

    req.actor = {
      userId: decoded.uid,
      roleId: assignment.roleId,
      roleName: assignment.name,
      roleType: assignment.roleType,
      organisationId: effectiveOrgId,
      branchId: effectiveBranchId,
      permissions,
    };

    return true;
  }
}
