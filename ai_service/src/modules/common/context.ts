import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { z } from 'zod';
import { config } from './config';

export interface Actor {
  userId: string;
  organisationId: string;
  branchId: string | null;
  role: string;
  permissions: string[];
}
export function canReviewQuestions(actor: Actor): boolean {
  return (
    actor.permissions.includes('ai_manage') ||
    actor.permissions.includes('ai_verify')
  );
}
interface AiRequest extends Request {
  actor: Actor;
}
export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Actor =>
    ctx.switchToHttp().getRequest<AiRequest>().actor,
);
export const RequirePermissions = (
  permission: 'ai_read' | 'ai_manage' | 'ai_verify' | 'ai_chat',
) => SetMetadata('ai-permission', permission);
const contextSchema = z.object({
  userId: z.uuid(),
  organisationId: z.uuid().nullable(),
  branchId: z.uuid().nullable(),
  role: z.string(),
  permissions: z.array(z.string()),
});
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  private window = 0;
  private readonly requests = new Map<string, number>();
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AiRequest>();
    if (!req.headers.authorization) throw new UnauthorizedException();
    const headers: Record<string, string> = {
      authorization: req.headers.authorization,
    };
    for (const key of [
      'x-active-role-id',
      'x-active-org-id',
      'x-active-branch-id',
    ]) {
      const value = req.headers[key];
      if (typeof value === 'string') headers[key] = value;
    }
    const response = await fetch(config.AI_BACKEND_URL + '/rbac/ai-context', {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    }).catch(() => {
      throw new ServiceUnavailableException('Identity service unavailable');
    });
    if (response.status === 401) throw new UnauthorizedException();
    if (response.status === 400)
      throw new BadRequestException('Select an active assignment');
    if (response.status === 403) throw new ForbiddenException();
    if (!response.ok)
      throw new ServiceUnavailableException('Identity service unavailable');
    const actor = contextSchema.parse(await response.json());
    const permission =
      this.reflector.get<string>('ai-permission', ctx.getHandler()) ??
      'ai_read';
    if (!actor.organisationId || !actor.permissions.includes(permission))
      throw new ForbiddenException();
    req.actor = { ...actor, organisationId: actor.organisationId };
    const now = Math.floor(Date.now() / 60000);
    if (now !== this.window) {
      this.window = now;
      this.requests.clear();
    }
    const count = (this.requests.get(actor.organisationId) ?? 0) + 1;
    this.requests.set(actor.organisationId, count);
    if (count > config.AI_REQUESTS_PER_MINUTE)
      throw new HttpException('Organisation request limit reached', 429);
    return true;
  }
}
export function validated<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new BadRequestException(
      result.error.issues.map((i) => i.path.join('.') + ' ' + i.message),
    );
  return result.data;
}
export const pagination = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().nonnegative().default(0),
});
