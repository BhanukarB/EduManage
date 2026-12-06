import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Database } from './database';
import { config } from './config';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get()
  async health(): Promise<{ status: string }> {
    try {
      if (!config.AI_BUCKET || !config.AI_QUEUE_URL)
        throw new Error('Missing AWS configuration');
      await this.db.tenant(
        '00000000-0000-0000-0000-000000000000',
        async (trx) => {
          await trx('ai.documents').select('id').limit(0);
        },
      );
      await this.db.write(async (trx) => {
        await trx('ai.generation_jobs').select('id').limit(0);
      });
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('AI service not ready');
    }
  }
}
