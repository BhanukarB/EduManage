import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class PaymentErrors implements ExceptionFilter {
  private readonly log = new Logger('PaymentApi');

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (error instanceof HttpException) {
      const body = error.getResponse();
      response
        .status(error.getStatus())
        .json(
          typeof body === 'string'
            ? { statusCode: error.getStatus(), message: error.message }
            : body,
        );
      return;
    }

    if (
      error instanceof Error &&
      'status' in error &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500 &&
      'type' in error &&
      typeof error.type === 'string' &&
      error.type.startsWith('entity.')
    ) {
      response.status(error.status).json({
        statusCode: error.status,
        message:
          error.status === 413 ? 'Request body too large' : 'Invalid JSON body',
      });
      return;
    }

    const pgCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : undefined;

    this.log.error(
      {
        event: 'request_failed',
        type: error instanceof Error ? error.name : 'unknown',
        ...(pgCode ? { code: pgCode } : {}),
        message: error instanceof Error ? error.message : 'unknown error',
      },
      error instanceof Error ? error.stack : undefined,
    );

    response
      .status(500)
      .json({ statusCode: 500, message: 'Payment request failed' });
  }
}
