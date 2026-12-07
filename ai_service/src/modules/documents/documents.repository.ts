import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../common/database';
import type { Actor } from '../common/context';
import type { Document, Job } from '../common/contracts';
import type { IngestionProgress } from '../processing/ingestion-pipeline';
import { extensionForMime } from './formats';

@Injectable()
export class DocumentsRepository {
  constructor(private readonly db: Database) {}

  registerUpload(
    a: Actor,
    hash: string,
    key: string,
    fileSize: number,
    fileName: string,
    mimeType = 'application/pdf',
  ): Promise<{
    documentId: string;
    jobId: string | null;
    processingStatus: number;
  }> {
    return this.db.write(async (trx) => {
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [
        hash,
      ]);
      let doc = await trx<Document>('ai.documents')
        .where('content_hash', hash)
        .first();
      if (!doc) {
        [doc] = await trx('ai.documents')
          .insert({
            id: randomUUID(),
            content_hash: hash,
            file_name: hash + extensionForMime(mimeType),
            s3_key: key,
            mime_type: mimeType,
            file_size: fileSize,
          })
          .returning<Document[]>('*');
      }
      await trx('ai.document_access')
        .insert({
          id: randomUUID(),
          document_id: doc.id,
          organisation_id: a.organisationId,
          uploaded_by: a.userId,
          file_name: fileName,
        })
        .onConflict(['document_id', 'organisation_id'])
        .ignore();

      let job = await trx<Job>('ai.generation_jobs')
        .where({ document_id: doc.id, job_type: 'document-ingestion' })
        .first();
      if (!job && doc.processing_status !== 2) {
        [job] = await trx('ai.generation_jobs')
          .insert({
            id: randomUUID(),
            organisation_id: a.organisationId,
            requested_by: a.userId,
            document_id: doc.id,
            job_type: 'document-ingestion',
            idempotency_key: 'ingest:' + doc.id,
            configuration: {},
          })
          .returning<Job[]>('*');
      }
      return {
        documentId: doc.id,
        jobId: job?.organisation_id === a.organisationId ? job.id : null,
        processingStatus: doc.processing_status,
      };
    });
  }

  list(
    organisationId: string,
    limit: number,
    offset: number,
  ): Promise<Partial<Document>[]> {
    return this.db.tenant(organisationId, (trx) =>
      trx<Document>('ai.documents as d')
        .join('ai.document_access as a', 'a.document_id', 'd.id')
        .select<Partial<Document>[]>(
          'd.id',
          'd.file_size',
          'd.page_count',
          'd.processing_status',
          'a.file_name',
        )
        .orderBy('d.id')
        .limit(limit)
        .offset(offset),
    );
  }

  async findAccessible(
    organisationId: string,
    id: string,
  ): Promise<(Document & { file_name: string | null }) | undefined> {
    return this.db.tenant(organisationId, (trx) =>
      trx<Document & { file_name: string | null }>('ai.documents as d')
        .join('ai.document_access as a', 'a.document_id', 'd.id')
        .where('d.id', id)
        .first(
          'd.id',
          'd.s3_key',
          'd.processing_status',
          'd.page_count',
          'd.metadata',
          'a.file_name',
        ),
    );
  }

  async bankStats(
    org: string,
    id: string,
    topicIds: string[],
    manage: boolean,
  ): Promise<{
    topics: { id: string; name: string }[];
    totalQuestions: number;
    verifiedQuestions: number;
    unverifiedQuestions: number;
  }> {
    return this.db.tenant(org, async (trx) => {
      const topics = await trx('ai.topics')
        .whereIn('id', topicIds)
        .select<{ id: string; name: string }[]>('id', 'name');
      const counts = await trx('ai.questions as q')
        .join('ai.question_documents as d', 'd.question_id', 'q.id')
        .where('d.document_id', id)
        .modify((q) => {
          if (!manage) q.where('q.verification_status', 1);
        })
        .groupBy('q.verification_status')
        .select('q.verification_status')
        .count<{ verification_status: number; count: string }[]>('* as count');
      const totalQuestions = counts.reduce(
        (sum, r) => sum + Number(r.count),
        0,
      );
      const verifiedQuestions = Number(
        counts.find((r) => r.verification_status === 1)?.count ?? 0,
      );
      return {
        topics,
        totalQuestions,
        verifiedQuestions,
        unverifiedQuestions: totalQuestions - verifiedQuestions,
      };
    });
  }

  async findIngestionProgress(
    documentId: string,
    processingStatus: number,
    pageCount: number | null,
  ): Promise<IngestionProgress | undefined> {
    if (processingStatus === 0) {
      return {
        stage: 'queued',
        totalPages: null,
        processedPages: 0,
        generatedChunks: 0,
      };
    }
    const job = await this.db.write((trx) =>
      trx<Job>('ai.generation_jobs')
        .where({ document_id: documentId, job_type: 'document-ingestion' })
        .orderBy('created_at', 'desc')
        .first('configuration', 'result'),
    );
    const configObj = (job?.configuration ?? {}) as Record<string, unknown>;
    const rawProgress = configObj.progress as
      | Partial<IngestionProgress>
      | undefined;
    const lastProcessedPage = Number(configObj.lastProcessedPage ?? 0);
    const nextChunkIndex = Number(configObj.nextChunkIndex ?? 0);
    const resultChunkCount = Number(
      (job?.result as Record<string, unknown> | undefined)?.chunkCount ?? 0,
    );

    if (processingStatus === 2) {
      return {
        stage: 'completed',
        totalPages: pageCount,
        processedPages:
          pageCount ?? rawProgress?.processedPages ?? lastProcessedPage,
        generatedChunks:
          resultChunkCount || rawProgress?.generatedChunks || nextChunkIndex,
      };
    }
    if (processingStatus === 3) {
      return {
        stage: 'failed',
        totalPages: rawProgress?.totalPages ?? pageCount,
        processedPages: rawProgress?.processedPages ?? lastProcessedPage,
        generatedChunks: rawProgress?.generatedChunks ?? nextChunkIndex,
      };
    }
    if (processingStatus === 1) {
      return {
        stage: rawProgress?.stage ?? 'extracting',
        totalPages: rawProgress?.totalPages ?? pageCount,
        processedPages: rawProgress?.processedPages ?? lastProcessedPage,
        generatedChunks: rawProgress?.generatedChunks ?? nextChunkIndex,
      };
    }
    return undefined;
  }

  async revokeAccess(
    organisationId: string,
    documentId: string,
  ): Promise<void> {
    await this.db.write(async (trx) => {
      if (
        !(await trx('ai.document_access')
          .where({ organisation_id: organisationId, document_id: documentId })
          .del())
      ) {
        throw new NotFoundException();
      }
    });
  }
}
