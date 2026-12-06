import { config } from '../common/config';
import { ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { Job } from '../common/contracts';

export async function ensureLease(
  trx: Knex.Transaction,
  job: Job,
  lease: string,
): Promise<Job> {
  const row = await trx<Job>('ai.generation_jobs')
    .where({ id: job.id, status: 1 })
    .whereRaw(
      "configuration->>'lease' = ? AND updated_at >= now() - (? * interval '1 second')",
      [lease, config.AI_LEASE_SECONDS],
    )
    .forUpdate()
    .first<Job>();
  if (!row) throw new ConflictException('Job lease expired');
  return row;
}
