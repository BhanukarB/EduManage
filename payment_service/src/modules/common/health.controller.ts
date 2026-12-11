import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Database } from './database';
import { Public } from './permissions';

export interface HealthResponse {
  status: 'ok';
}

@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get()
  async health(): Promise<HealthResponse> {
    try {
      await this.db.ping();
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('Payment service not ready');
    }
  }
}
