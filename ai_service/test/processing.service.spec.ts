import {
  ProcessingService,
  sampleRepresentativeText,
  splitPage,
} from '../src/modules/processing/processing.service';
import { ProcessingRepository } from '../src/modules/processing/processing.repository';
import type { Database } from '../src/modules/common/database';
import type { Storage } from '../src/modules/documents/storage';
import type { Models } from '../src/modules/providers/models';
import type { TopicsService } from '../src/modules/topics/topics.service';
import type { Job } from '../src/modules/common/contracts';

const mockExecFile = jest.fn();
jest.mock('node:child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));

jest.mock('node:fs/promises', () => ({
  mkdtemp: jest.fn().mockResolvedValue('/tmp/edbook-test'),
  writeFile: jest.fn().mockResolvedValue(undefined),
  readFile: jest.fn().mockResolvedValue(Buffer.from('PNG_BYTES')),
  unlink: jest.fn().mockResolvedValue(undefined),
  rm: jest.fn().mockResolvedValue(undefined),
}));

describe('ProcessingService & ProcessingRepository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('splits page text with overlap on word boundaries', () => {
    const text = 'Alpha beta gamma delta epsilon zeta eta theta iota kappa';
    const parts = splitPage(text, 25, 5);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 25)).toBe(true);
  });

  it('samples representative snippets across pages up to maxChars', () => {
    const pages = Array.from({ length: 20 }, (_, i) => `Page ${i + 1} content`);
    const sample = sampleRepresentativeText(pages, 500);
    expect(sample).toContain('Page 1');
    expect(sample).toContain('Page 20');
    expect(sample.length).toBeLessThanOrEqual(500);
  });

  it('skips multimodal LLM on native text-only pages, batches chunk writes, and records checkpoints', async () => {
    const docId = '22222222-2222-4222-8222-222222222222';
    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: '11111111-1111-4111-8111-111111111111',
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: docId,
      job_type: 'document-ingestion',
      status: 1,
      idempotency_key: 'ingest:' + docId,
      configuration: { lease: 'lease-1' },
      retry_count: 0,
    };

    mockExecFile.mockImplementation(
      (
        cmd: string,
        args: string[],
        _opts: unknown,
        cb: (err: null, res: { stdout: string; stderr: string }) => void,
      ) => {
        if (cmd === 'pdfinfo')
          return cb(null, { stdout: 'Pages:          2\n', stderr: '' });
        if (cmd === 'pdftotext' && args.includes('1')) {
          return cb(null, {
            stdout:
              'Page 1 has plenty of native educational text about Newton laws of motion and inertia.',
            stderr: '',
          });
        }
        if (cmd === 'pdftotext' && args.includes('2')) {
          return cb(null, { stdout: '', stderr: '' });
        }
        if (cmd === 'pdfimages')
          return cb(null, { stdout: 'page num type\n', stderr: '' });
        if (cmd === 'pdftoppm') return cb(null, { stdout: '', stderr: '' });
        return cb(null, { stdout: '', stderr: '' });
      },
    );

    let lastProcessedPage = 0;
    let nextChunkIndex = 0;
    const jobUpdateMock = jest.fn().mockResolvedValue(1);
    const db = {
      write: jest
        .fn()
        .mockImplementationOnce(async (cb) =>
          cb(() => ({
            where: () => ({
              first: async () => ({ id: docId, s3_key: 'documents/h.pdf' }),
            }),
          })),
        )
        .mockImplementation(async (cb) => {
          const trx = ((table: string) => {
            if (table === 'ai.generation_jobs') {
              return {
                where: () => ({
                  whereRaw: () => ({
                    forUpdate: () => ({
                      first: async () => ({
                        id: job.id,
                        configuration: {
                          lastProcessedPage,
                          nextChunkIndex,
                        },
                      }),
                    }),
                  }),
                  first: async () => ({
                    configuration: {
                      lastProcessedPage,
                      nextChunkIndex,
                    },
                  }),
                  update: jobUpdateMock,
                }),
              };
            }
            return {
              insert: () => ({
                onConflict: () => ({ merge: async () => undefined }),
              }),
            };
          }) as unknown as Record<string, unknown>;
          trx.raw = jest.fn((sql: string, bindings?: unknown[]) => {
            if (sql.includes('lastProcessedPage') && Array.isArray(bindings)) {
              lastProcessedPage = Number(bindings[0]);
              nextChunkIndex = Number(bindings[1]);
            }
            return { sql, bindings };
          });
          trx.fn = { now: () => 'NOW()' };
          return cb(trx);
        }),
    } as unknown as Database;

    const storage = {
      bytes: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
      putImmutable: jest.fn().mockResolvedValue(undefined),
    } as unknown as Storage;

    const models = {
      structured: jest.fn().mockResolvedValue({
        value: {
          description: 'Scanned diagram of a pulley system',
          kind: 'image',
        },
        model: 'google.gemma-4-e2b',
        inputTokens: 50,
        outputTokens: 20,
      }),
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.05),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
    } as unknown as Models;

    const topics = {
      identify: jest
        .fn()
        .mockResolvedValue(['33333333-3333-4333-8333-333333333333']),
    } as unknown as TopicsService;

    const repo = new ProcessingRepository(db);
    const service = new ProcessingService(repo, storage, models, topics);
    const result = await service.process(job, 'lease-1');

    expect(result).toEqual({
      pageCount: 2,
      chunkCount: 2,
      topicIds: ['33333333-3333-4333-8333-333333333333'],
      metrics: expect.objectContaining({
        totalMs: expect.any(Number),
        extractionMs: expect.any(Number),
        visualTranscriptionMs: expect.any(Number),
        embeddingMs: expect.any(Number),
        persistenceMs: expect.any(Number),
        topicIdentificationMs: expect.any(Number),
      }),
    });
    expect(models.structured).toHaveBeenCalledTimes(1);
    expect(storage.putImmutable).toHaveBeenCalledTimes(1);
    expect(models.embed).toHaveBeenCalledTimes(2);
    expect(lastProcessedPage).toBe(2);
    expect(nextChunkIndex).toBe(2);
  });
});
