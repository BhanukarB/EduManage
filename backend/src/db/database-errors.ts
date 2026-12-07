import {
  ArgumentsHost,
  Catch,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Logger } from '../logger';

const DB_EXHAUSTION_PG_CODES = new Set([
  '53000', // insufficient_resources
  '53300', // too_many_connections
  '53400', // configuration_limit_exceeded
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
]);

const DB_EXHAUSTION_NODE_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
]);

const DB_EXHAUSTION_MESSAGE_PATTERNS: RegExp[] = [
  /timeout acquiring a connection/i,
  /the pool is probably full/i,
  /sorry,\s*too many clients already/i,
  /remaining connection slots are reserved/i,
  /too many clients/i,
  /too many connections/i,
  /unable to acquire a connection/i,
  /pool is destroyed/i,
];

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  cause?: unknown;
}

function matchesConnectionExhaustion(error: unknown, depth: number): boolean {
  if (!error || typeof error !== 'object' || depth > 3) {
    return false;
  }

  const candidate = error as ErrorLike;

  if (candidate.name === 'KnexTimeoutError') {
    return true;
  }

  if (typeof candidate.code === 'string') {
    if (DB_EXHAUSTION_PG_CODES.has(candidate.code) || DB_EXHAUSTION_NODE_CODES.has(candidate.code)) {
      return true;
    }
  }

  if (typeof candidate.message === 'string') {
    if (DB_EXHAUSTION_MESSAGE_PATTERNS.some((pattern) => pattern.test(candidate.message as string))) {
      return true;
    }
  }

  if (candidate.cause !== undefined && candidate.cause !== error) {
    return matchesConnectionExhaustion(candidate.cause, depth + 1);
  }

  return false;
}

export function isDatabaseConnectionExhaustedError(error: unknown): boolean {
  return matchesConnectionExhaustion(error, 0);
}

export function createDatabaseUnavailableException(): ServiceUnavailableException {
  return new ServiceUnavailableException(
    'Database service is temporarily unavailable. Please try again shortly.',
  );
}

export function rethrowIfDatabaseUnavailable(error: unknown): void {
  if (isDatabaseConnectionExhaustedError(error)) {
    throw createDatabaseUnavailableException();
  }
}

@Catch()
export class DatabaseExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(DatabaseExceptionFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (isDatabaseConnectionExhaustedError(exception)) {
      const code =
        exception && typeof exception === 'object' && 'code' in exception
          ? String((exception as { code: unknown }).code)
          : undefined;
      this.logger.error('Database connection pool exhausted or unavailable', exception, {
        code,
      });
      super.catch(createDatabaseUnavailableException(), host);
      return;
    }

    super.catch(exception, host);
  }
}
