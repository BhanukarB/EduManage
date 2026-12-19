import { type Embedding } from '../providers/models';
import { embeddingColumns } from '../common/embedding';
import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../common/database';
import { config } from '../common/config';
import type { Actor } from '../common/context';
import type { Chunk, Job } from '../common/contracts';
import type { JobUsageOutcome } from '../providers/usage';
import { ensureLease } from './lease';

@Injectable()
export class JobsRepository {
  constructor(private readonly db: Database) {}

  list(
    a: Actor,
    limit: number,
    offset: number,
    id?: string,
  ): Promise<Partial<Job>[]> {
    return this.db.tenant(a.organisationId, (trx) =>
      trx<Job>('ai.generation_jobs')
        .whereNot('job_type', 'usage')
        .select(
          'id',
          'document_id',
          'job_type',
          'status',
          trx.raw(`case when job_type='question-generation' then
            jsonb_build_object('requestedCount', configuration->'generation'->'count',
              'totalAvailable', jsonb_array_length(coalesce(result->'questionIds','[]'::jsonb)),
              'questionIds',coalesce(result->'questionIds','[]'::jsonb),'reusedCount',null,'generatedCount',null)
              || coalesce(result,'{}'::jsonb)
            else result end as result`),
          'retry_count',
          trx.raw('?::int as max_attempts', [config.AI_JOB_MAX_ATTEMPTS]),
          'error_message',
          'completed_at',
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

  async getDailyTokenUsage(organisationId: string): Promise<number> {
    const row = await this.db.tenant(organisationId, (trx) =>
      trx('ai.generation_jobs')
        .where({
          job_type: 'usage',
          idempotency_key: 'usage/' + new Date().toISOString().slice(0, 10),
        })
        .sum<{ total: string | null }>({
          total: trx.raw(
            'coalesce(input_tokens, 0) + coalesce(output_tokens, 0)',
          ),
        })
        .first(),
    );
    return Number(row?.total ?? 0);
  }

  async markDispatched(id: string): Promise<void> {
    await this.db.write((trx) =>
      trx('ai.generation_jobs')
        .where({ id })
        .update({
          configuration: trx.raw(
            "configuration || jsonb_build_object('sentAt', now())",
          ),
          updated_at: trx.fn.now(),
        }),
    );
  }

  findIngestionJob(
    a: Actor,
    documentId: string,
  ): Promise<{ id: string } | undefined> {
    return this.db.tenant(a.organisationId, (trx) =>
      trx('ai.generation_jobs as j')
        .join(
          'ai.document_access as access',
          'access.document_id',
          'j.document_id',
        )
        .where({
          'access.organisation_id': a.organisationId,
          'j.organisation_id': a.organisationId,
          'j.document_id': documentId,
          'j.job_type': 'document-ingestion',
        })
        .first('j.id'),
    );
  }

  async resetForRetry(a: Actor, id: string): Promise<Job['job_type']> {
    return this.db.write(async (trx) => {
      const job = await trx<Job>('ai.generation_jobs')
        .where({ id, organisation_id: a.organisationId })
        .modify((q) => {
          if (a.branchId) q.where('requested_by', a.userId);
        })
        .forUpdate()
        .first<Job>();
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
      if (job.job_type === 'document-ingestion') {
        await trx('ai.documents')
          .where('id', job.document_id)
          .update({ processing_status: 0, updated_at: trx.fn.now() });
      }
      return job.job_type;
    });
  }

  dispatchable(): Promise<Array<{ id: string; job_type: Job['job_type'] }>> {
    return this.db.write(async (trx) => {
      const stale = trx.raw("now() - (? * interval '1 second')", [
        config.AI_LEASE_SECONDS,
      ]);
      const rows = await trx<Job>('ai.generation_jobs')
        .select('id', 'job_type')
        .where((q) => {
          q.where('status', 0).orWhere((s) => {
            s.where('status', 1).where('updated_at', '<', stale);
          });
        })
        .whereRaw(
          "coalesce((configuration->>'sentAt')::timestamptz, '-infinity') < now() - (? * interval '1 second')",
          [config.AI_LEASE_SECONDS],
        )
        .orderBy('created_at')
        .limit(10)
        .forUpdate()
        .skipLocked();
      const ids = rows.map((r) => r.id);
      if (ids.length) {
        await trx('ai.generation_jobs')
          .whereIn('id', ids)
          .update({
            configuration: trx.raw(
              "configuration || jsonb_build_object('sentAt', now())",
            ),
          });
      }
      return rows.map((r) => ({ id: r.id, job_type: r.job_type }));
    });
  }

  claim(
    id: string,
    ingestionOnly = false,
  ): Promise<{ job: Job; lease: string } | 'finished' | 'busy' | 'failed'> {
    return this.db.write(async (trx) => {
      const job = await trx<Job>('ai.generation_jobs')
        .where({ id })
        .forUpdate()
        .first();
      if (ingestionOnly && job && job.job_type !== 'document-ingestion')
        throw new ConflictException('Invalid ingestion job');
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
      ) {
        return 'busy';
      }
      const lease = randomUUID();
      await trx('ai.generation_jobs')
        .where({ id })
        .update({
          status: 1,
          started_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          configuration: {
            ...job.configuration,
            lease,
            lambdaMeter: undefined,
            topicsMeter: undefined,
            topicRun: undefined,
          },
        });
      if (job.job_type === 'document-ingestion') {
        await trx('ai.documents')
          .where('id', job.document_id)
          .update({ processing_status: 1, updated_at: trx.fn.now() });
      }
      return { job, lease };
    });
  }

  async heartbeat(id: string, lease: string): Promise<number> {
    return this.db.write((trx) =>
      trx('ai.generation_jobs')
        .where({ id, status: 1 })
        .whereRaw(
          "configuration->>'lease' = ? AND updated_at >= now() - (? * interval '1 second')",
          [lease, config.AI_LEASE_SECONDS],
        )
        .update({ updated_at: trx.fn.now() }),
    );
  }

  async findActiveWithLease(id: string, lease: string): Promise<Job> {
    const job = await this.db.write((trx) =>
      trx<Job>('ai.generation_jobs')
        .where({ id, status: 1 })
        .whereRaw(
          "configuration->>'lease' = ? AND updated_at >= now() - (? * interval '1 second')",
          [lease, config.AI_LEASE_SECONDS],
        )
        .first<Job>(),
    );
    if (!job) throw new ConflictException('Job lease expired');
    return job;
  }

  async releaseLease(id: string, lease: string): Promise<void> {
    await this.db.write(async (trx) => {
      const job = await trx<Job>('ai.generation_jobs')
        .where({ id, job_type: 'document-ingestion' })
        .forUpdate()
        .first();
      if (job?.configuration.lastReleasedLease === lease) return;
      if (!job) throw new ConflictException('Unknown ingestion job');
      await ensureLease(trx, job, lease);
      await trx('ai.generation_jobs')
        .where({ id })
        .update({
          status: 0,
          updated_at: trx.fn.now(),
          configuration: trx.raw(
            "(configuration - 'lease' - 'sentAt') || jsonb_build_object('lastReleasedLease', ?::text, 'checkpointUsage',jsonb_build_object('inputTokens',coalesce(input_tokens,0),'outputTokens',coalesce(output_tokens,0),'estimatedUsd',estimated_usd))",
            [lease],
          ),
        });
      await trx('ai.documents')
        .where({ id: job.document_id })
        .update({ processing_status: 0, updated_at: trx.fn.now() });
    });
  }

  async applied(
    id: string,
    lease: string,
    action: 'complete' | 'fail',
  ): Promise<boolean> {
    return this.db.write(async (trx) =>
      Boolean(
        await trx('ai.generation_jobs')
          .where({ id, job_type: 'document-ingestion' })
          .whereRaw(
            "configuration->>'lastCallbackLease'=? AND configuration->>'lastCallbackAction'=?",
            [lease, action],
          )
          .first('id'),
      ),
    );
  }

  async finish(
    job: Job,
    lease: string,
    outcome: JobUsageOutcome,
    errorMessage?: string,
  ): Promise<{ status: number; retryCount: number }> {
    return this.db.write(async (trx) => {
      const locked = await ensureLease(trx, job, lease);
      if (job.job_type === 'document-ingestion' && locked.configuration)
        job = locked;
      const result = outcome.result;
      const retry = job.retry_count + (result ? 0 : 1);
      const permanent =
        outcome.error instanceof z.ZodError ||
        (outcome.error instanceof HttpException &&
          [400, 403, 404, 409, 422, 429].includes(outcome.error.getStatus()));
      const status = result
        ? 2
        : permanent || retry >= config.AI_JOB_MAX_ATTEMPTS
          ? 3
          : 0;
      const prevInput = Number(job.input_tokens ?? 0);
      const prevOutput = Number(job.output_tokens ?? 0);
      const totalInput = prevInput + outcome.inputTokens;
      const totalOutput = prevOutput + outcome.outputTokens;
      const retryConfigPatch =
        status === 0
          ? {
              configuration: trx.raw(
                "(configuration - 'lease') || jsonb_build_object('sentAt', now())",
              ),
            }
          : {};
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          status,
          ...(job.job_type === 'document-ingestion'
            ? {
                configuration: {
                  ...job.configuration,
                  lastCallbackLease: lease,
                  lastCallbackAction: result ? 'complete' : 'fail',
                  ...(status === 0 ? { sentAt: new Date().toISOString() } : {}),
                },
              }
            : retryConfigPatch),
          result: result ?? locked.result ?? null,
          retry_count: retry,
          model_id: outcome.modelId ?? job.model_id ?? null,
          estimated_usd:
            Number(job.estimated_usd ?? 0) + (outcome.estimatedUsd ?? 0),
          input_tokens: totalInput || null,
          output_tokens: totalOutput || null,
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
        if (result) {
          await trx('ai.document_chunks')
            .where('document_id', job.document_id)
            .where('chunk_index', '>=', Number(result.chunkCount))
            .del();
        }
      }
      return { status, retryCount: retry };
    });
  }

  listChunksBatch(
    organisationId: string,
    documentId: string,
    cursor: string,
    limit = 16,
  ): Promise<Pick<Chunk, 'id' | 'content'>[]> {
    return this.db.tenant(organisationId, (trx) =>
      trx<Chunk>('ai.document_chunks')
        .where('document_id', documentId)
        .modify((q) => {
          if (cursor) q.where('id', '>', cursor);
        })
        .select('id', 'content')
        .orderBy('id')
        .limit(limit),
    );
  }

  async updateChunkEmbedding(
    job: Job,
    lease: string,
    chunkId: string,
    content: string,
    embedding: Embedding,
  ): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      await trx('ai.document_chunks')
        .where({ id: chunkId, document_id: job.document_id, content })
        .update({ ...embeddingColumns(embedding), updated_at: trx.fn.now() });
    });
  }
}
