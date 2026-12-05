import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Actor } from '../common/context';
import { Database } from '../common/database';
import type { Document, Job } from '../common/contracts';
import { Storage } from './storage';
import { QueuePublisher } from '../jobs/queue';
import { z } from 'zod';
import { config } from '../common/config';
export const upload = z.strictObject({
  size: z.number().int().min(5).max(config.AI_UPLOAD_BYTES),
  mimeType: z.literal('application/pdf'),
});
export const complete = z.strictObject({
  uploadId: z.uuid(),
  fileName: z.string().trim().min(1).max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
    @Optional() private readonly queue?: QueuePublisher,
  ) {}
  private staging(a: Actor, id: string): string {
    return ['staging', a.organisationId, a.userId, id].join('/');
  }
  private publisher(a: Actor): void {
    if (a.branchId)
      throw new ForbiddenException(
        'Organisation-wide publication requires an organisation assignment',
      );
  }
  async begin(
    a: Actor,
    size: number,
  ): Promise<{
    uploadId: string;
    url: string;
    headers: Record<string, string>;
  }> {
    this.publisher(a);
    const uploadId = randomUUID();
    return {
      uploadId,
      url: await this.storage.uploadUrl(this.staging(a, uploadId), size),
      headers: {
        'Content-Type': 'application/pdf',
        'If-None-Match': '*',
        'Content-Length': String(size),
      },
    };
  }
  async finish(
    a: Actor,
    input: z.infer<typeof complete>,
  ): Promise<{
    documentId: string;
    jobId: string | null;
    processingStatus: number;
  }> {
    this.publisher(a);
    const bytes = await this.storage.bytes(this.staging(a, input.uploadId));
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== input.sha256 || bytes.subarray(0, 5).toString() !== '%PDF-')
      throw new BadRequestException('Invalid PDF or checksum');
    const key = 'documents/' + hash + '.pdf';
    await this.storage.putImmutable(key, bytes, 'application/pdf');
    const created = await this.db.write(async (trx) => {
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
            file_name: hash + '.pdf',
            s3_key: key,
            mime_type: 'application/pdf',
            file_size: bytes.length,
          })
          .returning<Document[]>('*');
      }
      await trx('ai.document_access')
        .insert({
          id: randomUUID(),
          document_id: doc.id,
          organisation_id: a.organisationId,
          uploaded_by: a.userId,
          file_name: input.fileName,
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
    if (created.jobId) await this.queue?.publish(created.jobId);
    return created;
  }
  list(a: Actor, limit: number, offset: number): Promise<Partial<Document>[]> {
    return this.db.tenant(a.organisationId, (trx) =>
      trx<Document>('ai.documents as d')
        .join('ai.document_access as a', 'a.document_id', 'd.id')
        .select(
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
  async detail(
    a: Actor,
    id: string,
    withUrl: boolean,
  ): Promise<{
    id: string;
    fileName: string | null;
    processingStatus: number;
    pageCount: number | null;
    metadata: Record<string, unknown>;
    url?: string;
  }> {
    const doc = await this.db.tenant(a.organisationId, (trx) =>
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
    if (!doc) throw new NotFoundException();
    return {
      id: doc.id,
      fileName: doc.file_name ?? null,
      processingStatus: doc.processing_status,
      pageCount: doc.page_count,
      metadata: doc.metadata ?? {},
      ...(withUrl ? { url: await this.storage.url(doc.s3_key) } : {}),
    };
  }
  async revoke(a: Actor, id: string): Promise<void> {
    this.publisher(a);
    await this.db.write(async (trx) => {
      if (
        !(await trx('ai.document_access')
          .where({ organisation_id: a.organisationId, document_id: id })
          .del())
      )
        throw new NotFoundException();
    });
  }
}
