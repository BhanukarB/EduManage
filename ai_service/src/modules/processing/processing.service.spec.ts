import { ProcessingService, splitPage } from './processing.service';
import type { Database } from '../common/database';
import type { Storage } from '../documents/storage';
import type { Models } from '../providers/models';
import type { TopicsService } from '../topics/topics.service';
import type { Job } from '../common/contracts';

const mockExecFile = jest.fn();
jest.mock('node:child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));

jest.mock('node:fs/promises', () => ({
  mkdtemp: jest.fn().mockResolvedValue('/tmp/edbook-test'),
  writeFile: jest.fn().mockResolvedValue(undefined),
  readFile: jest.fn().mockResolvedValue(Buffer.from('PNG_BYTES')),
  rm: jest.fn().mockResolvedValue(undefined),
}));

describe('ProcessingService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('splits page text with overlap on word boundaries', () => {
    const text = 'Alpha beta gamma delta epsilon zeta eta theta iota kappa';
    const parts = splitPage(text, 25, 5);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 25)).toBe(true);
  });

  it('skips multimodal LLM on native text-only pages and invokes it only for visual/scanned pages', async () => {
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
          return cb(null, { stdout: '', stderr: '' }); // Scanned page
        }
        if (cmd === 'pdfimages')
          return cb(null, { stdout: 'page num type\n', stderr: '' });
        if (cmd === 'pdftoppm') return cb(null, { stdout: '', stderr: '' });
        return cb(null, { stdout: '', stderr: '' });
      },
    );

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
          const trx = (table: string) => {
            if (table === 'ai.generation_jobs') {
              return {
                where: () => ({
                  whereRaw: () => ({
                    forUpdate: () => ({ first: async () => ({ id: job.id }) }),
                  }),
                }),
              };
            }
            return {
              insert: () => ({
                onConflict: () => ({ merge: async () => undefined }),
              }),
            };
          };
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
      embed: jest.fn().mockResolvedValue(Array(512).fill(0.05)),
    } as unknown as Models;

    const topics = {
      identify: jest
        .fn()
        .mockResolvedValue(['33333333-3333-4333-8333-333333333333']),
    } as unknown as TopicsService;

    const service = new ProcessingService(db, storage, models, topics);
    const result = await service.process(job, 'lease-1');

    expect(result).toEqual({
      pageCount: 2,
      chunkCount: 2,
      topicIds: ['33333333-3333-4333-8333-333333333333'],
    });
    expect(models.structured).toHaveBeenCalledTimes(1); // Only page 2
    expect(storage.putImmutable).toHaveBeenCalledTimes(1);
    expect(models.embed).toHaveBeenCalledTimes(2);
  });
});
