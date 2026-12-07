import { z } from 'zod';
import { ConflictException, Injectable } from '@nestjs/common';
import { config } from '../common/config';
import { Database } from '../common/database';
import type { Document, Job } from '../common/contracts';
import { ensureLease } from '../jobs/lease';
import type { IngestionProgress } from './ingestion-pipeline';

@Injectable()
export class ProcessingRepository {
  constructor(private readonly db: Database) {}

  findDocumentById(id: string): Promise<Document | undefined> {
    return this.db.write((trx) =>
      trx<Document>('ai.documents').where({ id }).first(),
    );
  }

  async savePageChunksAndCheckpoint(
    job: Job,
    lease: string,
    rows: Array<Record<string, unknown>>,
    page: number,
    nextChunkIndex: number,
    totalPages?: number,
  ): Promise<void> {
    await this.db.write(async (trx) => {
      const current = await ensureLease(trx, job, lease);
      const priorPage = Number(current?.configuration.lastProcessedPage ?? 0),
        priorIndex = Number(current?.configuration.nextChunkIndex ?? 0);
      if (page === priorPage && nextChunkIndex === priorIndex) return;
      if (page !== priorPage + 1 || nextChunkIndex !== priorIndex + rows.length)
        throw new ConflictException('Invalid checkpoint sequence');
      const insertBatchSize = config.AI_DB_INSERT_BATCH_SIZE;
      for (let offset = 0; offset < rows.length; offset += insertBatchSize) {
        const batch = rows.slice(offset, offset + insertBatchSize);
        await trx('ai.document_chunks')
          .insert(batch)
          .onConflict(['document_id', 'chunk_index'])
          .merge([
            'content',
            'chunk_type',
            'page_number',
            'metadata',
            'embedding',
            'embedding_model',
            'embedding_space_id',
            'embedding_provider',
            'embedding_dimensions',
            'updated_at',
          ]);
      }
      const progress: IngestionProgress = {
        stage: 'persisting',
        totalPages: totalPages ?? null,
        processedPages: page,
        generatedChunks: nextChunkIndex,
      };
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          configuration: trx.raw(
            "configuration || jsonb_build_object('lastProcessedPage', ?::int, 'nextChunkIndex', ?::int, 'progress', ?::jsonb)",
            [page, nextChunkIndex, JSON.stringify(progress)],
          ),
          updated_at: trx.fn.now(),
        });
    });
  }

  async updateProgress(
    job: Job,
    lease: string,
    progress: IngestionProgress,
  ): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          configuration: trx.raw(
            "configuration || jsonb_build_object('progress', ?::jsonb)",
            [JSON.stringify(progress)],
          ),
          updated_at: trx.fn.now(),
        });
    });
  }

  async beginTopics(job: Job, lease: string): Promise<string[] | undefined> {
    return this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      const current = await trx<Job>('ai.generation_jobs')
        .where({ id: job.id })
        .first('configuration');
      const state = z
        .object({ ids: z.array(z.uuid()).optional() })
        .optional()
        .parse(current?.configuration.topicRun);
      if (state?.ids) return state.ids;
      if (state) throw new ConflictException('Topic extraction in progress');
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          configuration: trx.raw('configuration || ?::jsonb', [
            JSON.stringify({ topicRun: {} }),
          ]),
        });
    });
  }
  async finishTopics(job: Job, lease: string, ids: string[]): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          configuration: trx.raw('configuration || ?::jsonb', [
            JSON.stringify({ topicRun: { ids } }),
          ]),
        });
    });
  }
  async sampleDocumentChunks(
    documentId: string,
    maxChars: number,
    count: number,
  ): Promise<string> {
    if (!Number.isSafeInteger(count) || count < 1) return '';
    const n = Math.min(count, 10);
    const indices = Array.from({ length: n }, (_, i) =>
      Math.round((i * (count - 1)) / Math.max(1, n - 1)),
    );
    const rows = await this.db.write((trx) =>
      trx<{ content: string }>('ai.document_chunks')
        .where('document_id', documentId)
        .whereIn('chunk_index', indices)
        .orderBy('chunk_index')
        .select('content'),
    );
    return rows
      .map((row) => row.content.slice(0, Math.floor(maxChars / n)))
      .join('\n')
      .slice(0, maxChars);
  }
}
