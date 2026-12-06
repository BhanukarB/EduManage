import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Actor } from '../common/context';
import type { Document } from '../common/contracts';
import { config } from '../common/config';
import { DocumentsRepository } from './documents.repository';
import { Storage } from './storage';
import { QueuePublisher } from '../jobs/queue';
import { JobsService } from '../jobs/jobs.service';
import {
  SUPPORTED_MIME_TYPES,
  extensionForMime,
  inferMimeType,
  validateMagicBytes,
} from './formats';

export const upload = z.strictObject({
  size: z.number().int().min(5).max(config.AI_UPLOAD_BYTES),
  mimeType: z.enum(SUPPORTED_MIME_TYPES).default('application/pdf'),
});

export const complete = z.strictObject({
  uploadId: z.uuid(),
  fileName: z.string().trim().min(1).max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  mimeType: z.enum(SUPPORTED_MIME_TYPES).optional(),
});

@Injectable()
export class DocumentsService {
  constructor(
    private readonly repo: DocumentsRepository,
    private readonly storage: Storage,
    @Optional() private readonly queue?: QueuePublisher,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  private staging(a: Actor, id: string): string {
    return ['staging', a.organisationId, a.userId, id].join('/');
  }

  private publisher(a: Actor): void {
    if (a.branchId) {
      throw new ForbiddenException(
        'Organisation-wide publication requires an organisation assignment',
      );
    }
  }

  async begin(
    a: Actor,
    size: number,
    mimeType = 'application/pdf',
  ): Promise<{
    uploadId: string;
    url: string;
    headers: Record<string, string>;
  }> {
    this.publisher(a);
    const uploadId = randomUUID();
    return {
      uploadId,
      url: await this.storage.uploadUrl(
        this.staging(a, uploadId),
        size,
        mimeType,
      ),
      headers: {
        'Content-Type': mimeType,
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
    const mimeType = inferMimeType(input.fileName, input.mimeType);
    if (
      hash !== input.sha256 ||
      !validateMagicBytes(bytes.subarray(0, 64), mimeType)
    ) {
      throw new BadRequestException('Invalid document or checksum');
    }
    const ext = extensionForMime(mimeType);
    const key = 'documents/' + hash + ext;
    await this.storage.putImmutable(key, bytes, mimeType);
    const created = await this.repo.registerUpload(
      a,
      hash,
      key,
      bytes.length,
      input.fileName,
      mimeType,
    );
    if (
      created.jobId &&
      (await this.queue?.publish(created.jobId, 'document-ingestion'))
    ) {
      await this.jobs?.markDispatched(created.jobId);
    }
    return created;
  }

  list(a: Actor, limit: number, offset: number): Promise<Partial<Document>[]> {
    return this.repo.list(a.organisationId, limit, offset);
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
    const doc = await this.repo.findAccessible(a.organisationId, id);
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
    await this.repo.revokeAccess(a.organisationId, id);
  }
}
