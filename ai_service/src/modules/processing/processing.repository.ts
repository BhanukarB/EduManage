import { Injectable } from '@nestjs/common';
import { Database } from '../common/database';
import type { Document, Job } from '../common/contracts';
import { ensureLease } from '../jobs/lease';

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
  ): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      for (let offset = 0; offset < rows.length; offset += 16) {
        const batch = rows.slice(offset, offset + 16);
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
      await trx('ai.generation_jobs')
        .where({ id: job.id })
        .update({
          configuration: trx.raw(
            "configuration || jsonb_build_object('lastProcessedPage', ?::int, 'nextChunkIndex', ?::int)",
            [page, nextChunkIndex],
          ),
          updated_at: trx.fn.now(),
        });
    });
  }
}
