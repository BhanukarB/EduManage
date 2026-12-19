import { HttpException } from '@nestjs/common';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { JobsRepository } from '../src/modules/jobs/jobs.repository';
import type { Database } from '../src/modules/common/database';
import type { Job } from '../src/modules/common/contracts';
import type { QueuePublisher } from '../src/modules/jobs/queue';

describe('JobsService, JobsRepository & Worker recovery', () => {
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

    const jobs = new JobsService(new JobsRepository(db));
    await expect(jobs.claim(jobId)).resolves.toBe('finished');
    await expect(jobs.claim(jobId)).resolves.toBe('failed');
    await expect(jobs.claim(jobId)).resolves.toBe('busy');
  });

  it('accumulates token usage across failed attempts and marks job failed after AI_MAX_ATTEMPTS', async () => {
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
      retry_count: 2,
      input_tokens: 100,
      output_tokens: 25,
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

    const jobs = new JobsService(new JobsRepository(db));
    await jobs.finish(
      job,
      'lease-1',
      {
        result: null,
        inputTokens: 40,
        outputTokens: 10,
        modelId: 'google.gemma-4-e2b',
        models: ['google.gemma-4-e2b'],
        estimatedUsd: null,
      },
      'BedrockTimeout',
    );

    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 3,
        retry_count: 3,
        input_tokens: 140,
        output_tokens: 35,
        model_id: 'google.gemma-4-e2b',
        error_message: 'BedrockTimeout',
      }),
    );
  });

  it('enforces organisation daily AI token budget', async () => {
    const db = {
      tenant: jest.fn().mockResolvedValueOnce({ total: '600000' }),
    } as unknown as Database;

    const jobs = new JobsService(new JobsRepository(db));
    await expect(jobs.checkOrgDailyBudget(orgId)).rejects.toThrow(
      HttpException,
    );
  });

  it.each(['question-generation', 'document-ingestion'] as const)(
    'resets failed %s jobs before publishing',
    async (jobType) => {
      const queue = {
        publish: jest.fn().mockResolvedValue(true),
      } as unknown as QueuePublisher;
      const updateMock = jest.fn().mockResolvedValue(1);
      const db = {
        write: jest.fn(async (cb) => {
          const trx = jest.fn(() => ({
            where: () => ({
              modify: () => ({
                forUpdate: () => ({
                  first: async () => ({
                    id: jobId,
                    status: 3,
                    job_type: jobType,
                    document_id: docId,
                  }),
                }),
              }),
              update: updateMock,
            }),
          })) as unknown as Record<string, unknown>;
          trx.fn = { now: () => 'NOW()' };
          trx.raw = jest.fn();
          return cb(trx);
        }),
      } as unknown as Database;

      const repo = new JobsRepository(db);
      const lookup = jest
        .spyOn(repo, 'findIngestionJob')
        .mockResolvedValue({ id: jobId });
      const jobs = new JobsService(repo, queue);
      const actor = {
        userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        organisationId: orgId,
        branchId: null,
        role: 'org_admin',
        permissions: ['ai_manage'],
      };
      const res =
        jobType === 'document-ingestion'
          ? await jobs.retryIngestion(actor, docId)
          : await jobs.retry(actor, jobId);
      expect(res).toEqual({ jobId });
      expect(queue.publish).toHaveBeenCalledWith(jobId, jobType);
      expect(updateMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ status: 0, retry_count: 0 }),
      );
      const publishOrder = jest.mocked(queue.publish).mock
        .invocationCallOrder[0];
      expect(updateMock.mock.invocationCallOrder[0]).toBeLessThan(publishOrder);
      if (jobType === 'document-ingestion') {
        expect(lookup).toHaveBeenCalledWith(actor, docId);
        expect(updateMock).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({ processing_status: 0 }),
        );
        expect(updateMock.mock.invocationCallOrder[1]).toBeLessThan(
          publishOrder,
        );
      }
      expect(updateMock.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
        publishOrder,
      );
    },
  );
});
