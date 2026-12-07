import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
@Catch()
export class AiErrors implements ExceptionFilter {
  private readonly log = new Logger('AiApi');
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      response
        .status(error.getStatus())
        .json(
          typeof error.getResponse() === 'string'
            ? { statusCode: error.getStatus(), message: error.message }
            : error.getResponse(),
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
    // Knex and SDK exception messages can include bindings or document content.
    this.log.error({
      event: 'request_failed',
      type: error instanceof Error ? error.name : 'unknown',
    });
    response
      .status(500)
      .json({ statusCode: 500, message: 'AI request failed' });
  }
}
