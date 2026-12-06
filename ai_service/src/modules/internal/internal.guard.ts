import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { config } from '../common/config';

@Injectable()
export class InternalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = config.AI_INTERNAL_TOKEN;
    if (!expected) {
      throw new ServiceUnavailableException(
        'Internal API token not configured',
      );
    }
    const req = context.switchToHttp().getRequest<Request>();
    if (
      !req.secure &&
      !(
        process.env.NODE_ENV === 'test' &&
        req.socket.remoteAddress === '127.0.0.1'
      )
    )
      throw new UnauthorizedException('TLS required');
    const header = req.headers['x-internal-token'];
    const provided = typeof header === 'string' ? header : undefined;
    if (!provided) {
      throw new UnauthorizedException('Missing internal token');
    }
    const expectedBuf = Buffer.from(expected, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException('Invalid internal token');
    }
    return true;
  }
}
