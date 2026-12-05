import { JobsService } from './jobs.service';
import type { Database } from '../common/database';
import type { Job } from '../common/contracts';
import type { QueuePublisher } from './queue';

describe('JobsService & Worker recovery', () => {
  const jobId = '99999999-9999-4999-8999-999999999999';
  const docId = '22222222-2222-4222-8222-222222222222';
  const orgId = '11111111-1111-4111-8111-111111111111';

  it('handles duplicate SQS deliveries safely: returns finished/failed/busy without re-claiming', async () => {
    const db = {
      write: jest
        .fn()
        .mockImplementationOnce(async (cb) =>
          cb(() => ({
            where: () => ({
              forUpdate: () => ({
                first: async () => ({ id: jobId, status: 2 }),
              }),
            }),
          })),
        )
        .mockImplementationOnce(async (cb) =>
          cb(() => ({
            where: () => ({
              forUpdate: () => ({
                first: async () => ({ id: jobId, status: 3 }),
              }),
            }),
          })),
        )
        .mockImplementationOnce(async (cb) =>
          cb(() => ({
            where: () => ({
              forUpdate: () => ({
                first: async () => ({ id: jobId, status: 1 }),
              }),
              whereRaw: () => ({ first: async () => undefined }),
            }),
          })),
        ),
    } as unknown as Database;

    const jobs = new JobsService(db);
    await expect(jobs.claim(jobId)).resolves.toBe('finished');
    await expect(jobs.claim(jobId)).resolves.toBe('failed');
    await expect(jobs.claim(jobId)).resolves.toBe('busy');
  });

  it('marks job as failed after AI_MAX_ATTEMPTS and records error_message', async () => {
    const updateMock = jest.fn().mockResolvedValue(1);
    const job: Job = {
      id: jobId,
      organisation_id: orgId,
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: docId,
      job_type: 'document-ingestion',
      status: 1,
      idempotency_key: 'ingest:' + docId,
      configuration: { lease: 'lease-1' },
      retry_count: 2, // AI_MAX_ATTEMPTS defaults to 3 -> 2 + 1 = 3 -> status 3 (failed)
    };

    const db = {
      write: jest.fn(async (cb) => {
        const trx = jest.fn((table: string) => {
          if (table === 'ai.generation_jobs') {
            return {
              where: () => ({
                whereRaw: () => ({
                  forUpdate: () => ({ first: async () => ({ id: jobId }) }),
                }),
                update: updateMock,
              }),
            };
          }
          return { where: () => ({ update: updateMock }) };
        }) as unknown as Record<string, unknown>;
        trx.fn = { now: () => 'NOW()' };
        return cb(trx);
      }),
    } as unknown as Database;

    const jobs = new JobsService(db);
    await jobs.finish(job, 'lease-1', null, 'BedrockTimeout');

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 3,
        retry_count: 3,
        error_message: 'BedrockTimeout',
      }),
    );
  });

  it('re-publishes failed jobs on retry', async () => {
    const queue = {
      publish: jest.fn().mockResolvedValue(true),
    } as unknown as QueuePublisher;
    const db = {
      write: jest.fn(async (cb) => {
        const trx = jest.fn(() => ({
          where: () => ({
            modify: () => ({
              forUpdate: () => ({
                first: async () => ({
                  id: jobId,
                  status: 3,
                  job_type: 'question-generation',
                }),
              }),
            }),
            update: jest.fn().mockResolvedValue(1),
          }),
        })) as unknown as Record<string, unknown>;
        trx.fn = { now: () => 'NOW()' };
        trx.raw = jest.fn();
        return cb(trx);
      }),
    } as unknown as Database;

    const jobs = new JobsService(db, queue);
    const res = await jobs.retry(
      {
        userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        organisationId: orgId,
        branchId: null,
        role: 'org_admin',
        permissions: ['ai_manage'],
      },
      jobId,
    );
    expect(res).toEqual({ jobId });
    expect(queue.publish).toHaveBeenCalledWith(jobId);
  });
});
