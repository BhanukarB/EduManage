import { BadRequestException, HttpException } from '@nestjs/common';
import { z } from 'zod';
import {
  ModelRouter,
  InferenceFailureException,
} from '../src/modules/providers/model-router';
import {
  extractJsonPayload,
  type Models,
} from '../src/modules/providers/models';
import { QuestionsService } from '../src/modules/questions/questions.service';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Duplicates } from '../src/modules/questions/duplicates';
import type { Storage } from '../src/modules/documents/storage';
import { JobsRepository } from '../src/modules/jobs/jobs.repository';
import { describeJobFailure } from '../src/modules/jobs/worker';
import { runDocumentIngestion } from '../src/modules/processing/ingestion-pipeline';
import * as extractor from '../src/modules/processing/document-extractor';
import type { Database } from '../src/modules/common/database';
import type {
  Document,
  Generation,
  Job,
} from '../src/modules/common/contracts';

const mockBedrockSend = jest.fn();

jest.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: jest
    .fn()
    .mockImplementation(() => ({ send: mockBedrockSend })),
  ConverseCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'Converse', input })),
  InvokeModelCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'InvokeModel', input })),
}));

jest.mock('@aws-sdk/credential-provider-node', () => ({
  defaultProvider: jest.fn(() =>
    jest.fn().mockResolvedValue({ accessKeyId: 'k', secretAccessKey: 's' }),
  ),
}));

jest.mock('@smithy/signature-v4', () => ({
  SignatureV4: jest.fn().mockImplementation(() => ({
    sign: jest.fn(async (req) => ({
      ...req,
      headers: { ...req.headers, authorization: 'AWS4-HMAC-SHA256 ...' },
    })),
  })),
}));

describe('Question generation reliability, diagnostics & SQS lifecycle', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('extracts JSON from prose-wrapped responses and trailing commas while rejecting truncated JSON', () => {
    const wrapped =
      'Here are your questions:\n```json\n{"questions":[{"question":"Q1",}]}\n```\nHope this helps!';
    expect(extractJsonPayload(wrapped)).toEqual({
      questions: [{ question: 'Q1' }],
    });

    expect(() => extractJsonPayload('{"questions":[{"question":"cut')).toThrow(
      SyntaxError,
    );
  });

  it('logs sanitized model-router diagnostics on schema validation failure without leaking prompt or content', async () => {
    const router = new ModelRouter();
    const warnSpy = jest
      .spyOn((router as unknown as { log: { warn: jest.Mock } }).log, 'warn')
      .mockImplementation(() => undefined);

    const secretPrompt = 'SENSITIVE_DOCUMENT_TEXT_DO_NOT_LOG';
    const generatedContent = 'GENERATED_SECRET_ANSWER_DO_NOT_LOG';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                question: generatedContent,
              }),
            },
          },
        ],
        usage: { prompt_tokens: 42, completion_tokens: 18 },
      }),
    });

    mockBedrockSend.mockResolvedValueOnce({
      stopReason: 'max_tokens',
      output: { message: { content: [{ text: '{"partial":' }] } },
      usage: { inputTokens: 40, outputTokens: 3000 },
    });

    await expect(
      router.structured(
        'questionGeneration',
        { instruction: 'Return JSON', data: secretPrompt },
        z.strictObject({
          question: z.string(),
          answer: z.string(),
        }),
      ),
    ).rejects.toThrow(InferenceFailureException);

    expect(warnSpy).toHaveBeenCalledTimes(2);
    const firstDiag = warnSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(firstDiag).toMatchObject({
      event: 'model_router_diagnostic',
      task: 'questionGeneration',
      provider: 'mantle',
      model: 'google.gemma-4-e2b',
      finishReason: 'stop',
      responseValidationFailure: 'schema_validation_error',
      missingSchemaFields: ['answer'],
      inputTokens: 42,
      outputTokens: 18,
      retryReason: 'schema_validation_error',
      willRetry: true,
    });

    const secondDiag = warnSpy.mock.calls[1][0] as Record<string, unknown>;
    expect(secondDiag).toMatchObject({
      event: 'model_router_diagnostic',
      task: 'questionGeneration',
      provider: 'bedrock',
      model: 'amazon.nova-lite-v1:0',
      finishReason: 'max_tokens',
      responseValidationFailure: 'truncated',
      inputTokens: 40,
      outputTokens: 3000,
      retryReason: 'truncated_output',
      willRetry: false,
    });

    const serializedLogs = JSON.stringify(warnSpy.mock.calls);
    expect(serializedLogs).not.toContain(secretPrompt);
    expect(serializedLogs).not.toContain(generatedContent);
  });

  it('maps compact source IDs back to UUIDs, preserves partially valid batches, and shrinks batch size on truncated output', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const docId = '22222222-2222-4222-8222-222222222222';
    const topicId = '33333333-3333-4333-8333-333333333333';
    const chunkId = '44444444-4444-4444-8444-444444444444';

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 3,
    };

    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: orgId,
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: docId,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k',
      configuration: { generation: g },
      retry_count: 0,
    };

    let savedSeq = 0;
    const savedPayloads: Array<{
      chunkIds: string[];
      topicIds: string[];
      question: string;
    }> = [];

    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Algebra'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Algebra' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content: 'Linear equations have degree 1.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
      saveGeneratedQuestion: jest
        .fn()
        .mockImplementation(
          async (
            _job,
            _lease,
            _g,
            q: { chunkIds: string[]; topicIds: string[]; question: string },
          ) => {
            savedPayloads.push(q);
            savedSeq += 1;
            return `00000000-0000-4000-8000-00000000000${savedSeq}`;
          },
        ),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue(undefined),
    } as unknown as Duplicates;

    // 1st generation call (batch 3) fails with truncated output -> shrinks to batch 1
    // 2nd generation call (batch 1) returns 1 valid item (with compact C1/T1)
    // 3rd generation call (batch 1) returns 1 valid + 1 invalid item (batch of 2 requested? no, batchSize=1, or let's test partial valid in batch)
    const structuredMock = jest
      .fn()
      // Call 1: questionGeneration (batch 3) -> truncated!
      .mockRejectedValueOnce(
        new InferenceFailureException(
          'truncated',
          'Inference failed: response',
        ),
      )
      // Call 2: questionGeneration (batch 1) -> returns 2 items (1 valid with C1/T1, 1 invalid missing answer)
      // Wait: slice(0, count) takes 1 when batchSize=1. So let's return 1 valid item on call 2,
      // then 1 valid item on call 3, then 1 valid item on call 4.
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 100,
        outputTokens: 120,
        value: {
          questions: [
            {
              question: 'What is the degree of a linear equation?',
              answer: '1',
              explanation: 'By definition.',
              options: ['1', '2', '3', '4'],
              correctOptions: ['1'],
              chunkIds: ['C1'],
              topicIds: ['T1'],
              extraModelField: 'ignored',
            },
          ],
        },
      })
      // Call 3: questionValidation for Q1
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 20,
        outputTokens: 10,
        value: { results: [{ index: 0, supported: true }] },
      })
      // Call 4: questionGeneration (batch 1) -> Q2
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 100,
        outputTokens: 120,
        value: {
          questions: [
            {
              question: 'Which equation is linear?',
              answer: 'x + 1 = 0',
              explanation: null,
              options: ['x + 1 = 0', 'x^2 = 1'],
              correctOptions: ['x + 1 = 0'],
              chunkIds: ['C1'],
              topicIds: ['T1'],
            },
          ],
        },
      })
      // Call 5: questionValidation for Q2
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 20,
        outputTokens: 10,
        value: { results: [{ index: 0, supported: true }] },
      })
      // Call 6: questionGeneration (batch 1) -> Q3
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 100,
        outputTokens: 120,
        value: {
          questions: [
            {
              question: 'What is the highest power of x in ax + b = 0?',
              answer: '1',
              options: ['0', '1'],
              correctOptions: ['1'],
              chunkIds: ['C1'],
              topicIds: ['T1'],
            },
          ],
        },
      })
      // Call 7: questionValidation for Q3
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 20,
        outputTokens: 10,
        value: { results: [{ index: 0, supported: true }] },
      });

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: [0.1, 0.2],
        provider: 'bedrock',
        model: 'titan',
        spaceId: 's1',
        dimensions: 512,
      }),
      embedBatch: jest.fn().mockResolvedValue([
        {
          vector: [0.1, 0.2],
          provider: 'bedrock',
          model: 'titan',
          spaceId: 's1',
          dimensions: 512,
        },
      ]),
      structured: structuredMock,
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );

    const res = await service.generate(job, 'lease-1');
    expect(res.questionIds).toHaveLength(3);
    expect(savedPayloads).toHaveLength(3);
    expect(savedPayloads[0].chunkIds).toEqual([chunkId]);
    expect(savedPayloads[0].topicIds).toEqual([topicId]);

    // Verify prompt sent compact IDs C1 and T1 instead of raw UUIDs in sources/topics
    const firstGenCallData = JSON.parse(
      (structuredMock.mock.calls[0][1] as { data: string }).data,
    ) as {
      sources: Array<{ id: string }>;
      topics: Array<{ id: string }>;
    };
    expect(firstGenCallData.sources[0].id).toBe('C1');
    expect(firstGenCallData.topics[0].id).toBe('T1');
  });

  it('preserves partially valid items in a batch when another item in the same batch is malformed', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const docId = '22222222-2222-4222-8222-222222222222';
    const topicId = '33333333-3333-4333-8333-333333333333';
    const chunkId = '44444444-4444-4444-8444-444444444444';

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 2,
    };

    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: orgId,
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: docId,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k',
      configuration: { generation: g },
      retry_count: 0,
    };

    let savedSeq = 0;
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Algebra'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Algebra' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content: 'Linear equations have degree 1.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
      saveGeneratedQuestion: jest.fn().mockImplementation(async () => {
        savedSeq += 1;
        return `00000000-0000-4000-8000-00000000000${savedSeq}`;
      }),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue(undefined),
    } as unknown as Duplicates;

    const structuredMock = jest
      .fn()
      // Batch 1: 1 valid item + 1 malformed item (missing answer)
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 100,
        outputTokens: 120,
        value: {
          questions: [
            {
              question: 'Valid Q1',
              answer: 'A1',
              options: ['A1', 'B1'],
              correctOptions: ['A1'],
              chunkIds: ['C1'],
              topicIds: ['T1'],
            },
            {
              question: 'Broken Q2 without answer',
              options: ['X', 'Y'],
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 20,
        outputTokens: 10,
        value: { results: [{ index: 0, supported: true }] },
      })
      // Batch 2: generates the remaining 1 question
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 80,
        outputTokens: 90,
        value: {
          questions: [
            {
              question: 'Valid Q2',
              answer: 'A2',
              options: ['A2', 'B2'],
              correctOptions: ['A2'],
              chunkIds: ['C1'],
              topicIds: ['T1'],
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        model: 'mantle/google.gemma-4-e2b',
        inputTokens: 20,
        outputTokens: 10,
        value: { results: [{ index: 0, supported: true }] },
      });

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: [0.1, 0.2],
        provider: 'bedrock',
        model: 'titan',
        spaceId: 's1',
        dimensions: 512,
      }),
      embedBatch: jest.fn().mockResolvedValue([
        {
          vector: [0.1, 0.2],
          provider: 'bedrock',
          model: 'titan',
          spaceId: 's1',
          dimensions: 512,
        },
      ]),
      structured: structuredMock,
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );

    const res = await service.generate(job, 'lease-1');
    expect(res.questionIds).toHaveLength(2);
    expect(repo.saveGeneratedQuestion).toHaveBeenCalledTimes(2);
  });

  it('distinguishes permanent validation errors from transient failures in JobsRepository.finish and describes failures clearly', async () => {
    const updateMock = jest.fn().mockResolvedValue(1);
    const db = {
      write: jest.fn(async (cb) => {
        const trx = jest.fn(() => ({
          where: () => ({
            whereRaw: () => ({
              forUpdate: () => ({
                first: async () => ({
                  id: '99999999-9999-4999-8999-999999999999',
                  configuration: { lease: 'lease-1' },
                }),
              }),
            }),
            update: updateMock,
          }),
        })) as unknown as Record<string, unknown>;
        trx.fn = { now: () => 'NOW()' };
        trx.raw = jest.fn((sql: string) => ({ __raw: sql }));
        return cb(trx);
      }),
    } as unknown as Database;

    const jobsRepo = new JobsRepository(db);
    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: '11111111-1111-4111-8111-111111111111',
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: null,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k',
      configuration: { lease: 'lease-1' },
      retry_count: 0,
    };

    // Permanent 400 error -> immediately status 3 on attempt 1
    const permRes = await jobsRepo.finish(
      job,
      'lease-1',
      {
        result: null,
        inputTokens: 10,
        outputTokens: 0,
        modelId: null,
        models: [],
        estimatedUsd: null,
        error: new BadRequestException('Invalid inference input'),
      },
      'Invalid inference input',
    );
    expect(permRes).toEqual({ status: 3, retryCount: 1 });

    // Transient 502 error -> status 0 (scheduled for retry) with sentAt patched
    const transRes = await jobsRepo.finish(
      job,
      'lease-1',
      {
        result: null,
        inputTokens: 10,
        outputTokens: 0,
        modelId: null,
        models: [],
        estimatedUsd: null,
        error: new InferenceFailureException(
          'truncated',
          'Inference failed: response',
        ),
      },
      describeJobFailure(
        new InferenceFailureException(
          'truncated',
          'Inference failed: response',
        ),
      ),
    );
    expect(transRes).toEqual({ status: 0, retryCount: 1 });
    expect(updateMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: 0,
        retry_count: 1,
        error_message: 'Model output was truncated before completion',
      }),
    );

    expect(describeJobFailure(new HttpException('Safety rejection', 422))).toBe(
      'Safety rejection',
    );
  });

  it('recovers from invalid transcription kind enum via existing ModelRouter fallback without losing content', async () => {
    const router = new ModelRouter();
    const warnSpy = jest
      .spyOn((router as unknown as { log: { warn: jest.Mock } }).log, 'warn')
      .mockImplementation(() => undefined);

    jest.spyOn(extractor, 'createExtractionPlan').mockResolvedValue({
      totalPages: 1,
      getPage: async (pageNumber) => ({
        pageNumber,
        nativeText: 'Chapter 12 Electricity',
        defaultChunkType: 'text',
        needsVisualTranscription: true,
        renderPng: async () => Buffer.from('fake-png-bytes'),
      }),
    });

    // Primary model (Gemma) returns invalid enum value "diagram"
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                description: 'Ohm law circuit showing V = IR',
                kind: 'diagram',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 20 },
      }),
    });

    // Fallback model (Nova Lite) returns valid enum value "image"
    mockBedrockSend.mockResolvedValueOnce({
      stopReason: 'end_turn',
      output: {
        message: {
          content: [
            {
              text: JSON.stringify({
                description: 'Ohm law circuit showing V = IR',
                kind: 'image',
              }),
            },
          ],
        },
      },
      usage: { inputTokens: 60, outputTokens: 25 },
    });

    jest.spyOn(router, 'embedBatch').mockResolvedValue([
      {
        vector: Array(512).fill(0.01),
        provider: 'bedrock',
        model: 'amazon.titan-embed-text-v2:0',
        spaceId: 'titan-512',
        dimensions: 512,
      },
    ]);

    const savedRows: Array<{
      content: string;
      chunk_type: string;
      metadata: Record<string, unknown>;
    }> = [];
    const doc = {
      id: '22222222-2222-4222-8222-222222222222',
      s3_key: 'documents/electricity.pdf',
      mime_type: 'application/pdf',
      file_name: 'electricity.pdf',
      processing_status: 1,
      page_count: null,
      metadata: {},
    } as Document;
    const job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: '11111111-1111-4111-8111-111111111111',
      document_id: doc.id,
      job_type: 'document-ingestion',
      status: 1,
      configuration: {},
    } as Job;

    const outcome = await runDocumentIngestion({
      job,
      doc,
      storage: {
        downloadToFile: jest.fn().mockResolvedValue(undefined),
        putImmutable: jest.fn().mockResolvedValue(undefined),
      },
      models: router,
      sink: {
        savePageChunksAndCheckpoint: async (_page, _next, rows) => {
          savedRows.push(...rows);
        },
        identifyTopics: async () => [],
      },
    });

    expect(outcome.status).toBe('completed');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toMatchObject({
      event: 'model_router_diagnostic',
      task: 'transcription',
      responseValidationFailure: 'schema_validation_error',
      willRetry: true,
    });
    expect(mockBedrockSend).toHaveBeenCalledTimes(1);
    expect(savedRows).toHaveLength(1);
    expect(savedRows[0].chunk_type).toBe('image');
    expect(savedRows[0].content).toContain('Ohm law circuit showing V = IR');
    expect(savedRows[0].metadata).toMatchObject({
      chapter: 'Chapter 12 Electricity',
    });
  });
});
