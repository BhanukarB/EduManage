import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../common/database';
import type { Actor } from '../common/context';
import type { Document, Job } from '../common/contracts';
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
