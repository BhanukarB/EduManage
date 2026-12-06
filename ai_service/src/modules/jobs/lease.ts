import { ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { Job } from '../common/contracts';

export async function ensureLease(
  trx: Knex.Transaction,
  job: Job,
  lease: string,
): Promise<void> {
  const row = await trx<Job>('ai.generation_jobs')
    .where({ id: job.id, status: 1 })
    .whereRaw("configuration->>'lease' = ?", [lease])
    .forUpdate()
    .first('id');
  if (!row) throw new ConflictException('Job lease expired');
}
