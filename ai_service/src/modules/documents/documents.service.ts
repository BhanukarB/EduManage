import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { canReviewQuestions, type Actor } from '../common/context';
import type { Document } from '../common/contracts';
import type { IngestionProgress } from '../processing/ingestion-pipeline';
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
    allowBranch = false,
  ): Promise<{
    uploadId: string;
    url: string;
    headers: Record<string, string>;
  }> {
    if (!allowBranch) this.publisher(a);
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
    allowBranch = false,
  ): Promise<{
    documentId: string;
    jobId: string | null;
    processingStatus: number;
  }> {
    if (!allowBranch) this.publisher(a);
    const source = this.staging(a, input.uploadId);
    const { hash, head, size, etag, version } =
      await this.storage.inspectUpload(source);
    const mimeType = inferMimeType(input.fileName, input.mimeType);
    if (hash !== input.sha256 || !validateMagicBytes(head, mimeType)) {
      throw new BadRequestException('Invalid document or checksum');
    }
    const ext = extensionForMime(mimeType);
    const key = 'documents/' + hash + ext;
    await this.storage.copyUpload(source, key, mimeType, etag, version);
    const created = await this.repo.registerUpload(
      a,
      hash,
      key,
      size,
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
    progress?: IngestionProgress;
    url?: string;
  }> {
    const doc = await this.repo.findAccessible(a.organisationId, id);
    if (!doc) throw new NotFoundException();
    const progress =
      !withUrl && typeof this.repo.findIngestionProgress === 'function'
        ? await this.repo.findIngestionProgress(
            id,
            doc.processing_status,
            doc.page_count,
          )
        : undefined;
    return {
      id: doc.id,
      fileName: doc.file_name ?? null,
      processingStatus: doc.processing_status,
      pageCount: doc.page_count,
      metadata: doc.metadata ?? {},
      ...(!withUrl
        ? {
            ...(progress ? { progress } : {}),
            ...(await this.repo.bankStats(
              a.organisationId,
              id,
              z.array(z.uuid()).catch([]).parse(doc.metadata?.topicIds),
              canReviewQuestions(a),
            )),
            generationAvailable:
              doc.processing_status === 2 &&
              a.permissions.includes('ai_manage'),
          }
        : {}),
      ...(withUrl ? { url: await this.storage.url(doc.s3_key) } : {}),
    };
  }

  async revoke(a: Actor, id: string): Promise<void> {
    this.publisher(a);
    await this.repo.revokeAccess(a.organisationId, id);
  }
}
