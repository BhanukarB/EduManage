import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../common/database';
import { config } from '../common/config';
import type { Actor } from '../common/context';
import type { Job } from '../common/contracts';
import { ensureLease } from '../questions/questions.repository';
import { QueuePublisher } from './queue';
@Injectable()
export class JobsService {
  constructor(
    private readonly db: Database,
    @Optional() private readonly queue?: QueuePublisher,
  ) {}
  async list(
    a: Actor,
    limit: number,
    offset: number,
    id?: string,
  ): Promise<Partial<Job>[]> {
    return this.db.tenant(a.organisationId, (trx) =>
      trx<Job>('ai.generation_jobs')
        .select(
          'id',
          'document_id',
          'job_type',
          'status',
          'result',
          'retry_count',
          'error_message',
          'created_at',
          'updated_at',
        )
        .modify((q) => {
          if (a.branchId) q.where('requested_by', a.userId);
          if (id) q.where({ id });
        })
        .orderBy('created_at', 'desc')
        .limit(limit)
        .offset(offset),
    );
  }
  async retry(a: Actor, id: string): Promise<{ jobId: string }> {
    await this.db.write(async (trx) => {
      const job = await trx<Job>('ai.generation_jobs')
        .where({ id, organisation_id: a.organisationId })
        .modify((q) => {
          if (a.branchId) q.where('requested_by', a.userId);
        })
        .forUpdate()
        .first();
      if (!job) throw new NotFoundException();
      if (job.status !== 3)
        throw new ConflictException('Only failed jobs can be retried');
      await trx('ai.generation_jobs')
        .where({ id })
        .update({
          status: 0,
          retry_count: 0,
          updated_at: trx.fn.now(),
          error_message: null,
          completed_at: null,
          configuration: trx.raw("configuration - 'sentAt' - 'lease'"),
        });
      if (job.job_type === 'document-ingestion')
        await trx('ai.documents')
          .where('id', job.document_id)
          .update({ processing_status: 0, updated_at: trx.fn.now() });
    });
    await this.queue?.publish(id);
    return { jobId: id };
  }
  // A timestamp reservation expires if the process dies before SQS accepts the message.
  dispatchable(): Promise<string[]> {
    return this.db.write(async (trx) => {
      const stale = trx.raw("now() - (? * interval '1 second')", [
        config.AI_LEASE_SECONDS,
      ]);
      const rows = await trx<Job>('ai.generation_jobs')
        .select('id')
        .where((q) =>
          q
            .where('status', 0)
            .orWhere((s) =>
              s.where('status', 1).where('updated_at', '<', stale),
            ),
        )
        .whereRaw(
          "coalesce((configuration->>'sentAt')::timestamptz, '-infinity') < now() - (? * interval '1 second')",
          [config.AI_LEASE_SECONDS],
        )
        .orderBy('created_at')
        .limit(10)
        .forUpdate()
        .skipLocked();
      const ids = rows.map((r) => r.id);
      if (ids.length)
        await trx('ai.generation_jobs')
          .whereIn('id', ids)
          .update({
            configuration: trx.raw(
              "configuration || jsonb_build_object('sentAt',now())",
            ),
          });
      return ids;
    });
  }
  claim(
    id: string,
  ): Promise<{ job: Job; lease: string } | 'finished' | 'busy' | 'failed'> {
    return this.db.write(async (trx) => {
      const job = await trx<Job>('ai.generation_jobs')
        .where({ id })
        .forUpdate()
        .first();
      if (!job || job.status === 2) return 'finished';
      if (job.status === 3) return 'failed';
      if (
        job.status === 1 &&
        !(await trx('ai.generation_jobs')
          .where({ id })
          .whereRaw("updated_at < now() - (? * interval '1 second')", [
            config.AI_LEASE_SECONDS,
          ])
          .first('id'))
      )
        return 'busy';
      const lease = randomUUID();
      await trx('ai.generation_jobs')
        .where({ id })
        .update({
          status: 1,
          started_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          configuration: { ...job.configuration, lease },
        });
      if (job.job_type === 'document-ingestion')
        await trx('ai.documents')
          .where('id', job.document_id)
          .update({ processing_status: 1, updated_at: trx.fn.now() });
      return { job, lease };
    });
  }
  heartbeat(id: string, lease: string): Promise<number> {
    return this.db.write((trx) =>
      trx('ai.generation_jobs')
        .where({ id, status: 1 })
        .whereRaw("configuration->>'lease'=?", [lease])
        .update({ updated_at: trx.fn.now() }),
    );
  }
  async finish(
    job: Job,
    lease: string,
    result: Record<string, unknown> | null,
    errorMessage?: string,
  ): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      const retry = job.retry_count + (result ? 0 : 1);
      const status = result ? 2 : retry >= config.AI_MAX_ATTEMPTS ? 3 : 0;
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          status,
          result: result ?? null,
          retry_count: retry,
          model_id: result?.modelId ?? null,
          input_tokens: result?.inputTokens ?? null,
          output_tokens: result?.outputTokens ?? null,
          error_message: result ? null : (errorMessage ?? 'Processing failed'),
          completed_at: status >= 2 ? trx.fn.now() : null,
          updated_at: trx.fn.now(),
        });
      if (job.job_type === 'document-ingestion') {
        await trx('ai.documents')
          .where('id', job.document_id)
          .update({
            processing_status: status,
            page_count: result?.pageCount ?? null,
            updated_at: trx.fn.now(),
            ...(result ? { metadata: { topicIds: result.topicIds } } : {}),
          });
        if (result)
          await trx('ai.document_chunks')
            .where('document_id', job.document_id)
            .where('chunk_index', '>=', Number(result.chunkCount))
            .del();
      }
    });
  }
}
