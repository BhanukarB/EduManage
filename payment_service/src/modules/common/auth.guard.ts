import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import jwt, { type JwtPayload, type VerifyOptions } from 'jsonwebtoken';
import { config } from './config';
import { PUBLIC_METADATA_KEY } from './permissions';
import { RbacRepository, type RoleAssignment } from './rbac.repository';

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

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().actor,
);

export function isOrgWideActor(actor: Actor): boolean {
  return actor.roleName === 'super_admin' || actor.roleName === 'org_admin';
}

export function isStaffActor(actor: Actor): boolean {
  return (
    actor.roleName === 'super_admin' ||
    actor.roleName === 'org_admin' ||
    actor.roleName === 'branch_manager'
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
    throw new ForbiddenException('Role cannot access student records');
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
      (!orgId ||
        (row.name === 'super_admin' && row.orgId === null) ||
        orgId === row.orgId) &&
      (!branchId ||
        ((row.name === 'super_admin' || row.name === 'org_admin') &&
          row.branchId === null) ||
        branchId === row.branchId),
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
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbac: RbacRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      PUBLIC_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) {
      throw new UnauthorizedException('Bearer token is required');
    }
    if (!config.JWT_SECRET) {
      throw new ServiceUnavailableException('JWT_SECRET is not configured');
    }

    const verifyOptions: VerifyOptions = {
      algorithms: ['HS256'],
      ignoreExpiration: false,
      ...(config.JWT_ISSUER ? { issuer: config.JWT_ISSUER } : {}),
      ...(config.JWT_AUDIENCE ? { audience: config.JWT_AUDIENCE } : {}),
    };

    let decoded: JwtPayload;
    try {
      const verified = jwt.verify(token, config.JWT_SECRET, verifyOptions);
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
    if (typeof decoded.exp !== 'number') {
      throw new UnauthorizedException('Token expiration required');
    }
    const tokenPurpose =
      typeof decoded.purpose === 'string'
        ? decoded.purpose
        : typeof decoded.token_type === 'string'
          ? decoded.token_type
          : undefined;
    if (tokenPurpose && tokenPurpose !== 'access') {
      throw new UnauthorizedException('Invalid token purpose');
    }
    if (!Array.isArray(decoded.roles)) {
      throw new UnauthorizedException('Invalid access token');
    }

    const roleId = parseScopeHeader(req.headers['x-active-role-id']);
    const orgId = parseScopeHeader(req.headers['x-active-org-id']);
    const branchId = parseScopeHeader(req.headers['x-active-branch-id']);

    const assignments = await this.rbac.getActiveAssignments(decoded.uid);
    const assignment = selectAssignment(assignments, roleId, orgId, branchId);

    if (assignment.name !== 'super_admin' && !assignment.orgId) {
      throw new ForbiddenException(
        'Non-global role requires an organisation assignment',
      );
    }
    if (assignment.name === 'branch_manager' && !assignment.branchId) {
      throw new ForbiddenException(
        'Branch manager role requires a branch assignment',
      );
    }

    const effectiveOrgId = assignment.orgId ?? orgId;
    if (!effectiveOrgId) {
      throw new BadRequestException('Select an organisation');
    }

    const effectiveBranchId = assignment.branchId ?? branchId ?? null;
    const [branchOk, permissions] = await Promise.all([
      effectiveBranchId
        ? this.rbac.branchBelongsToOrg(effectiveBranchId, effectiveOrgId)
        : Promise.resolve(true),
      assignment.name === 'super_admin'
        ? Promise.resolve<string[]>([])
        : this.rbac.getRolePermissionNames(assignment.roleId),
    ]);

    if (!branchOk) {
      throw new ForbiddenException(
        'Branch is outside the selected organisation',
      );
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
