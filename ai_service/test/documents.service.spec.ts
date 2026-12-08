import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { DocumentsRepository } from '../src/modules/documents/documents.repository';
import type { Actor } from '../src/modules/common/context';
import type { Database } from '../src/modules/common/database';
import type { Storage } from '../src/modules/documents/storage';
import type { QueuePublisher } from '../src/modules/jobs/queue';

describe('DocumentsService & DocumentsRepository', () => {
  const orgA: Actor = {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    organisationId: '11111111-1111-4111-8111-111111111111',
    branchId: null,
    role: 'org_admin',
    permissions: ['ai_read', 'ai_manage'],
  };
  const orgB: Actor = {
    userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    organisationId: '22222222-2222-4222-8222-222222222222',
    branchId: null,
    role: 'org_admin',
    permissions: ['ai_read', 'ai_manage'],
  };

  it('blocks branch-scoped actors from publishing org-wide documents', async () => {
    const service = new DocumentsService(
      {} as DocumentsRepository,
      {} as Storage,
    );
    await expect(
      service.begin(
        { ...orgA, branchId: '33333333-3333-4333-8333-333333333333' },
        1024,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects non-PDF bytes or mismatched sha256 checksum', async () => {
    const storage = {
      inspectUpload: jest
        .fn()
        .mockResolvedValue({ hash: 'wrong', head: Buffer.from('NOT-A-PDF') }),
    } as unknown as Storage;
    const service = new DocumentsService({} as DocumentsRepository, storage);

    await expect(
      service.finish(orgA, {
        uploadId: '44444444-4444-4444-8444-444444444444',
        fileName: 'notes.pdf',
        sha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deduplicates identical PDFs across orgs using advisory lock and hides other org job IDs', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4\nhello');
    const hash = createHash('sha256').update(pdfBytes).digest('hex');
    const docId = '55555555-5555-4555-8555-555555555555';
    const jobId = '66666666-6666-4666-8666-666666666666';

    const storage = {
      inspectUpload: jest.fn().mockResolvedValue({
        hash,
        head: pdfBytes,
        size: pdfBytes.length,
        etag: 'etag',
      }),
      copyUpload: jest.fn().mockResolvedValue(undefined),
    } as unknown as Storage;
    const queue = {
      publish: jest.fn().mockResolvedValue(true),
    } as unknown as QueuePublisher;

    const makeTrx = (existingDoc: unknown, existingJob: unknown) => {
      const trx = jest.fn((table: string) => {
        if (table === 'ai.documents') {
          return {
            where: () => ({ first: async () => existingDoc }),
            insert: () => ({
              returning: async () => [{ id: docId, processing_status: 0 }],
            }),
          };
        }
        if (table === 'ai.document_access') {
          return {
            insert: () => ({
              onConflict: () => ({ ignore: async () => undefined }),
            }),
          };
        }
        if (table === 'ai.generation_jobs') {
          return {
            where: () => ({ first: async () => existingJob }),
            insert: () => ({
              returning: async () => [
                { id: jobId, organisation_id: orgA.organisationId },
              ],
            }),
          };
        }
        return {};
      }) as unknown as Record<string, unknown>;
      trx.raw = jest.fn().mockResolvedValue(undefined);
      return trx;
    };

    const db = {
      write: jest
        .fn()
        .mockImplementationOnce(async (cb) => cb(makeTrx(null, null)))
        .mockImplementationOnce(async (cb) =>
          cb(
            makeTrx(
              { id: docId, processing_status: 1 },
              { id: jobId, organisation_id: orgA.organisationId },
            ),
          ),
        ),
    } as unknown as Database;

    const repo = new DocumentsRepository(db);
    const service = new DocumentsService(repo, storage, queue);

    const first = await service.finish(orgA, {
      uploadId: '77777777-7777-4777-8777-777777777777',
      fileName: 'bio.pdf',
      sha256: hash,
    });
    expect(first).toEqual({ documentId: docId, jobId, processingStatus: 0 });
    expect(queue.publish).toHaveBeenCalledWith(jobId, 'document-ingestion');

    const second = await service.finish(orgB, {
      uploadId: '88888888-8888-4888-8888-888888888888',
      fileName: 'renamed-bio.pdf',
      sha256: hash,
    });
    expect(second).toEqual({
      documentId: docId,
      jobId: null,
      processingStatus: 1,
    });
  });

  it('revokes only the calling organisation document_access grant on delete', async () => {
    const del = jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const db = {
      write: jest.fn(async (cb) => cb(() => ({ where: () => ({ del }) }))),
    } as unknown as Database;

    const repo = new DocumentsRepository(db);
    const service = new DocumentsService(repo, {} as Storage);
    await expect(
      service.revoke(orgA, '55555555-5555-4555-8555-555555555555'),
    ).resolves.toBeUndefined();
    await expect(
      service.revoke(orgB, '55555555-5555-4555-8555-555555555555'),
    ).rejects.toThrow(NotFoundException);
  });

  it('requires both completed processing and ai_manage permission for generationAvailable', async () => {
    const docId = '55555555-5555-4555-8555-555555555555';
    const repo = {
      findAccessibleMany: jest.fn().mockResolvedValue([
        {
          id: docId,
          file_name: 'notes.pdf',
          processing_status: 2,
          page_count: 5,
          metadata: { topicIds: [] },
        },
      ]),
      bankStatsMany: jest.fn().mockResolvedValue(
        new Map([
          [
            docId,
            {
              topics: [],
              totalQuestions: 2,
              verifiedQuestions: 1,
              unverifiedQuestions: 1,
            },
          ],
        ]),
      ),
    } as unknown as DocumentsRepository;
    const service = new DocumentsService(repo, {} as Storage);

    const managerStatus = await service.detail(orgA, docId, false);
    expect(managerStatus).toMatchObject({ generationAvailable: true });

    const verifierStatus = await service.detail(
      { ...orgA, permissions: ['ai_read', 'ai_verify'] },
      docId,
      false,
    );
    expect(verifierStatus).toMatchObject({ generationAvailable: false });

    jest.mocked(repo.findAccessibleMany).mockResolvedValueOnce([
      {
        id: docId,
        file_name: 'notes.pdf',
        processing_status: 1,
        page_count: null,
        metadata: { topicIds: [] },
        s3_key: 'k',
        file_size: '10',
      },
    ]);
    const processingStatus = await service.detail(orgA, docId, false);
    expect(processingStatus).toMatchObject({ generationAvailable: false });
  });

  it('returns bulk document statuses with batched queries, deduplication, and tenant isolation (FE-01)', async () => {
    const docId = '22222222-2222-4222-8222-222222222222';
    const foreignId = '33333333-3333-4333-8333-333333333333';
    const repo = {
      findAccessibleMany: jest.fn().mockResolvedValue([
        {
          id: docId,
          file_name: 'notes.pdf',
          processing_status: 2,
          page_count: 10,
          metadata: { topicIds: [] },
          s3_key: 'k',
          file_size: '10',
        },
      ]),
      bankStatsMany: jest.fn().mockResolvedValue(
        new Map([
          [
            docId,
            {
              topics: [],
              totalQuestions: 5,
              verifiedQuestions: 3,
              unverifiedQuestions: 2,
            },
          ],
        ]),
      ),
    } as unknown as DocumentsRepository;
    const service = new DocumentsService(
      repo,
      {} as unknown as Storage,
      {} as unknown as JobsService,
    );

    const result = await service.statuses(orgA, [docId, docId, foreignId]);
    expect(repo.findAccessibleMany).toHaveBeenCalledTimes(1);
    expect(repo.findAccessibleMany).toHaveBeenCalledWith(orgA.organisationId, [
      docId,
      foreignId,
    ]);
    expect(repo.bankStatsMany).toHaveBeenCalledTimes(1);
    expect(Object.keys(result.statuses)).toEqual([docId]);
    expect(result.statuses[docId]).toMatchObject({
      id: docId,
      processingStatus: 2,
      totalQuestions: 5,
      generationAvailable: true,
    });
  });
});
