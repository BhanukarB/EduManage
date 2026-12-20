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
    return (await this.findAccessibleMany(organisationId, [id]))[0];
  }

  async findAccessibleMany(
    organisationId: string,
    ids: string[],
  ): Promise<Array<Document & { file_name: string | null }>> {
    if (!ids.length) return [];
    return this.db.tenant(organisationId, (trx) =>
      trx<Document & { file_name: string | null }>('ai.documents as d')
        .join('ai.document_access as a', 'a.document_id', 'd.id')
        .whereIn('d.id', ids)
        .select(
          'd.id',
          'd.s3_key',
          'd.processing_status',
          'd.page_count',
          'd.metadata',
          'a.file_name',
        ),
    );
  }

  async bankStatsMany(
    org: string,
    docs: Array<{ id: string; topicIds: string[] }>,
    manage: boolean,
  ): Promise<
    Map<
      string,
      {
        topics: { id: string; name: string }[];
        totalQuestions: number;
        verifiedQuestions: number;
        unverifiedQuestions: number;
      }
    >
  > {
    const result = new Map<
      string,
      {
        topics: { id: string; name: string }[];
        totalQuestions: number;
        verifiedQuestions: number;
        unverifiedQuestions: number;
      }
    >();
    if (!docs.length) return result;
    const docIds = docs.map((d) => d.id);
    const allTopicIds = Array.from(new Set(docs.flatMap((d) => d.topicIds)));

    return this.db.tenant(org, async (trx) => {
      const topics = allTopicIds.length
        ? await trx('ai.topics')
            .whereIn('id', allTopicIds)
            .select<{ id: string; name: string }[]>('id', 'name')
        : [];
      const topicById = new Map(topics.map((t) => [t.id, t]));

      const counts = await trx('ai.questions as q')
        .join('ai.question_documents as d', 'd.question_id', 'q.id')
        .whereIn('d.document_id', docIds)
        .modify((q) => {
          if (!manage) q.where('q.verification_status', 1);
          else q.whereNot('q.verification_status', 2);
        })
        .groupBy('d.document_id', 'q.verification_status')
        .select('d.document_id', 'q.verification_status')
        .count<
          Array<{
            document_id: string;
            verification_status: number;
            count: string;
          }>
        >('* as count');

      const statsByDoc = new Map<
        string,
        { totalQuestions: number; verifiedQuestions: number }
      >();
      for (const row of counts) {
        const entry = statsByDoc.get(row.document_id) ?? {
          totalQuestions: 0,
          verifiedQuestions: 0,
        };
        const n = Number(row.count);
        entry.totalQuestions += n;
        if (row.verification_status === 1) entry.verifiedQuestions += n;
        statsByDoc.set(row.document_id, entry);
      }

      for (const doc of docs) {
        const countsEntry = statsByDoc.get(doc.id) ?? {
          totalQuestions: 0,
          verifiedQuestions: 0,
        };
        result.set(doc.id, {
          topics: doc.topicIds
            .map((tid) => topicById.get(tid))
            .filter((t): t is { id: string; name: string } => Boolean(t)),
          totalQuestions: countsEntry.totalQuestions,
          verifiedQuestions: countsEntry.verifiedQuestions,
          unverifiedQuestions:
            countsEntry.totalQuestions - countsEntry.verifiedQuestions,
        });
      }
      return result;
    });
  }

  async findIngestionProgressMany(
    docs: Array<{
      id: string;
      processing_status: number;
      page_count: number | null;
    }>,
  ): Promise<Map<string, IngestionProgress>> {
    const result = new Map<string, IngestionProgress>();
    const needJobIds = docs
      .filter((d) => d.processing_status !== 0)
      .map((d) => d.id);

    const jobsByDoc = new Map<
      string,
      Pick<Job, 'document_id' | 'configuration' | 'result'>
    >();
    if (needJobIds.length) {
      const jobs = await this.db.write((trx) =>
        trx<Job>('ai.generation_jobs')
          .distinctOn('document_id')
          .whereIn('document_id', needJobIds)
          .andWhere('job_type', 'document-ingestion')
          .orderBy([
            { column: 'document_id', order: 'asc' },
            { column: 'created_at', order: 'desc' },
          ])
          .select('document_id', 'configuration', 'result'),
      );
      for (const job of jobs) {
        if (job.document_id) jobsByDoc.set(job.document_id, job);
      }
    }

    for (const doc of docs) {
      if (doc.processing_status === 0) {
        result.set(doc.id, {
          stage: 'queued',
          totalPages: null,
          processedPages: 0,
          generatedChunks: 0,
        });
        continue;
      }
      const job = jobsByDoc.get(doc.id);
      const configObj = job?.configuration ?? {};
      const rawProgress = configObj.progress as
        Partial<IngestionProgress> | undefined;
      const lastProcessedPage = Number(configObj.lastProcessedPage ?? 0);
      const nextChunkIndex = Number(configObj.nextChunkIndex ?? 0);
      const resultChunkCount = Number(
        (job?.result as Record<string, unknown> | undefined)?.chunkCount ?? 0,
      );

      if (doc.processing_status === 2) {
        result.set(doc.id, {
          stage: 'completed',
          totalPages: doc.page_count,
          processedPages:
            doc.page_count ?? rawProgress?.processedPages ?? lastProcessedPage,
          generatedChunks:
            resultChunkCount || rawProgress?.generatedChunks || nextChunkIndex,
        });
      } else if (doc.processing_status === 3) {
        result.set(doc.id, {
          stage: 'failed',
          totalPages: rawProgress?.totalPages ?? doc.page_count,
          processedPages: rawProgress?.processedPages ?? lastProcessedPage,
          generatedChunks: rawProgress?.generatedChunks ?? nextChunkIndex,
        });
      } else if (doc.processing_status === 1) {
        result.set(doc.id, {
          stage: rawProgress?.stage ?? 'extracting',
          totalPages: rawProgress?.totalPages ?? doc.page_count,
          processedPages: rawProgress?.processedPages ?? lastProcessedPage,
          generatedChunks: rawProgress?.generatedChunks ?? nextChunkIndex,
        });
      }
    }
    return result;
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
