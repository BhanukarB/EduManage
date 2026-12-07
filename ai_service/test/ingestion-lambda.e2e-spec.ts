import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Context, SQSEvent } from 'aws-lambda';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import { config } from '../src/modules/common/config';
import { InternalController } from '../src/modules/internal/internal.controller';
import { InternalGuard } from '../src/modules/internal/internal.guard';
import { InternalService } from '../src/modules/internal/internal.service';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { ProcessingRepository } from '../src/modules/processing/processing.repository';
import { DailyAccounting } from '../src/modules/providers/accounting';
import { TopicsService } from '../src/modules/topics/topics.service';
import { createIngestionHandler } from '../src/lambda/ingestion-handler';
import { InternalApiClient } from '../src/lambda/internal-client';
import type { Storage } from '../src/modules/documents/storage';
import type { ModelRouter } from '../src/modules/providers/model-router';
import type { Job } from '../src/modules/common/contracts';

describe('Lambda Ingestion & Internal NestJS APIs (Integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  const prevToken = config.AI_INTERNAL_TOKEN;

  const jobId = '99999999-9999-4999-8999-999999999999';
  const docId = '22222222-2222-4222-8222-222222222222';
  const orgId = '11111111-1111-4111-8111-111111111111';
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const leaseId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const topicId = '33333333-3333-4333-8333-333333333333';

  let jobState: Job;
  let persistedChunks: Array<Record<string, unknown>>;
  let sampleFilePath: string;

  beforeAll(async () => {
    config.AI_INTERNAL_TOKEN = 'test-internal-secret-token-123456';
    sampleFilePath = join(tmpdir(), 'edbook-e2e-sample.txt');
    await writeFile(
      sampleFilePath,
      'Page one content about thermodynamics.\n'.repeat(160),
    );

    const jobsService = {
      applied: jest.fn().mockResolvedValue(false),
      claim: jest.fn(async () => {
        if (jobState.status === 2) return 'finished';
        if (jobState.status === 3) return 'failed';
        if (jobState.status === 1) return 'busy';
        jobState = {
          ...jobState,
          status: 1,
          configuration: { ...jobState.configuration, lease: leaseId },
        };
        return { job: jobState, lease: leaseId };
      }),
      heartbeat: jest.fn(async () => (jobState.status === 1 ? 1 : 0)),
      findActiveWithLease: jest.fn(async () => jobState),
      continueIngestion: jest.fn(async () => {
        jobState = {
          ...jobState,
          status: 0,
          configuration: {
            lastProcessedPage: jobState.configuration.lastProcessedPage,
            nextChunkIndex: jobState.configuration.nextChunkIndex,
          },
        };
      }),
      finish: jest.fn(async (_job, _lease, outcome) => {
        jobState = {
          ...jobState,
          status: outcome.result ? 2 : 3,
          result: outcome.result,
        };
      }),
    } as unknown as JobsService;

    const processingRepo = {
      findDocumentById: jest.fn(async () => ({
        id: docId,
        s3_key: 'documents/sample.txt',
        mime_type: 'text/plain',
        file_name: 'sample.txt',
        file_size: '5000',
        page_count: null,
        processing_status: 0,
        metadata: {},
      })),
      savePageChunksAndCheckpoint: jest.fn(
        async (
          _job: unknown,
          _lease: unknown,
          rows: Array<Record<string, unknown>>,
          page: number,
          nextChunkIndex: number,
        ) => {
          persistedChunks.push(...rows);
          jobState = {
            ...jobState,
            configuration: {
              ...jobState.configuration,
              lastProcessedPage: page,
              nextChunkIndex,
            },
          };
        },
      ),
      beginTopics: jest.fn(),
      finishTopics: jest.fn(),
      updateProgress: jest.fn(),
      sampleDocumentChunks: jest.fn(async () => 'Thermodynamics sample'),
    } as unknown as ProcessingRepository;

    const accounting = {
      reserve: jest.fn(async () => {
        return async () => undefined;
      }),
      settle: jest.fn(async () => undefined),
    } as unknown as DailyAccounting;

    const topicsService = {
      identify: jest.fn(async () => [topicId]),
    } as unknown as TopicsService;

    const moduleRef = await Test.createTestingModule({
      controllers: [InternalController],
      providers: [
        InternalGuard,
        InternalService,
        { provide: JobsService, useValue: jobsService },
        { provide: ProcessingRepository, useValue: processingRepo },
        { provide: DailyAccounting, useValue: accounting },
        { provide: TopicsService, useValue: topicsService },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    config.AI_INTERNAL_TOKEN = prevToken;
    await app?.close();
  });

  beforeEach(() => {
    persistedChunks = [];
    jobState = {
      id: jobId,
      organisation_id: orgId,
      requested_by: userId,
      document_id: docId,
      job_type: 'document-ingestion',
      status: 0,
      idempotency_key: 'ingest:' + docId,
      configuration: {},
      retry_count: 0,
    };
  });

  it('rejects unauthenticated requests to internal endpoints', async () => {
    const server = app.getHttpServer() as Parameters<typeof request>[0];
    await request(server).post(`/internal/jobs/${jobId}/claim`).expect(401);

    await request(server)
      .post(`/internal/jobs/${jobId}/claim`)
      .set('x-internal-token', 'wrong-token')
      .expect(401);
  });

  it('returns only the failed SQS item when a claim callback is unavailable', async () => {
    const client = new InternalApiClient(baseUrl, config.AI_INTERNAL_TOKEN);
    jest
      .spyOn(client, 'claim')
      .mockRejectedValueOnce(new Error('callback unavailable'))
      .mockResolvedValueOnce({ status: 'finished' });
    const run = createIngestionHandler({ client, storage: {} as Storage });
    const event = {
      Records: ['first', 'duplicate'].map((messageId) => ({
        messageId,
        body: JSON.stringify({ id: jobId }),
      })),
    } as SQSEvent;
    const result = await run(event, {
      getRemainingTimeInMillis: () => 120000,
    } as Context);
    expect(result.batchItemFailures).toEqual([{ itemIdentifier: 'first' }]);
  });
  it('checkpoints before Lambda timeout, resumes without regenerating chunks, and ignores duplicate deliveries', async () => {
    const client = new InternalApiClient(baseUrl, config.AI_INTERNAL_TOKEN);
    const storage = {
      downloadToFile: jest.fn(async (_key: string, destPath: string) => {
        await copyFile(sampleFilePath, destPath);
      }),
      putImmutable: jest.fn(async () => undefined),
    } as unknown as Storage;

    const embedCalls: string[] = [];
    const createModels = () =>
      ({
        embed: jest.fn(async (_task: string, text: string) => {
          embedCalls.push(text);
          return {
            vector: Array(512).fill(0.01),
            provider: 'bedrock',
            model: 'amazon.titan-embed-text-v2:0',
            spaceId: 'titan-v2-normalized-512',
            dimensions: 512,
          };
        }),
      }) as unknown as ModelRouter;

    const handler = createIngestionHandler({
      client,
      storage,
      createModels,
    });

    const event: SQSEvent = {
      Records: [
        {
          messageId: 'msg-1',
          receiptHandle: 'rh-1',
          body: JSON.stringify({ id: jobId }),
          attributes: {} as never,
          messageAttributes: {},
          md5OfBody: '',
          eventSource: 'aws:sqs',
          eventSourceARN: 'arn:aws:sqs:ap-southeast-2:123:ingest',
          awsRegion: 'ap-southeast-2',
        },
      ],
    };

    // First invocation: allow 1 page, then trigger timeout buffer so it checkpoints and releases
    let checks = 0;
    const timeoutContext = {
      getRemainingTimeInMillis: () => (checks++ < 2 ? 120_000 : 1_000),
    } as Context;

    const firstRes = await handler(event, timeoutContext);
    expect(firstRes.batchItemFailures).toEqual([]);
    expect(jobState.status).toBe(0);
    expect(jobState.configuration.lastProcessedPage).toBe(1);
    const chunksAfterFirst = persistedChunks.length;
    expect(chunksAfterFirst).toBeGreaterThan(0);

    // Second invocation: plenty of time remaining -> resumes from page 2 and completes
    const fullContext = {
      getRemainingTimeInMillis: () => 300_000,
    } as Context;
    const secondRes = await handler(event, fullContext);
    expect(secondRes.batchItemFailures).toEqual([]);
    expect(jobState.status).toBe(2);
    expect(persistedChunks.length).toBeGreaterThan(chunksAfterFirst);

    // Third invocation (duplicate SQS delivery): sees finished status and acknowledges immediately
    const embedCountBeforeDup = embedCalls.length;
    const dupRes = await handler(event, fullContext);
    expect(dupRes.batchItemFailures).toEqual([]);
    expect(embedCalls.length).toBe(embedCountBeforeDup);
  });
});
