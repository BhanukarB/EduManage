import { HttpException } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { config } from '../src/modules/common/config';
import type { Actor } from '../src/modules/common/context';
import type { Generation, Job } from '../src/modules/common/contracts';
import type { Storage } from '../src/modules/documents/storage';
import type { JobsService } from '../src/modules/jobs/jobs.service';
import { createExtractionPlan } from '../src/modules/processing/document-extractor';
import { ModelRouter } from '../src/modules/providers/model-router';
import type { Models } from '../src/modules/providers/models';
import { validateRegistry } from '../src/modules/providers/registry';
import { getUsageSnapshot, withJobUsage } from '../src/modules/providers/usage';
import type { Duplicates } from '../src/modules/questions/duplicates';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { ChatService } from '../src/modules/rag/chat.service';
import type { RagRepository } from '../src/modules/rag/rag.repository';

const mockExecFile = jest.fn();
jest.mock('node:child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));

describe('EdBook AI Performance Optimisations & Benchmarks', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('skips decorative PDF images and prose figure references while keeping real diagrams and scanned pages', async () => {
    mockExecFile.mockImplementation(
      (
        cmd: string,
        args: string[],
        _opts: unknown,
        cb: (err: null, res: { stdout: string; stderr: string }) => void,
      ) => {
        if (cmd === 'pdfinfo') {
          return cb(null, { stdout: 'Pages:          4\n', stderr: '' });
        }
        if (cmd === 'pdfimages') {
          return cb(null, {
            stdout: [
              'page   num  type   width height color comp bpc  enc interp  object ID x-ppi y-ppi size ratio',
              '--------------------------------------------------------------------------------------------',
              '   1     0 image     16    16  rgb    3   8  png    no         5  0   150   150 0.2K 1.0%',
              '   1     1 smask    800   600  gray   1   8  png    no         6  0   150   150 2.0K 1.0%',
              '   3     2 image    640   480  rgb    3   8  jpeg   no         7  0   150   150  42K 4.0%',
            ].join('\n'),
            stderr: '',
          });
        }
        if (cmd === 'pdftotext') {
          const pageArgIdx = args.indexOf('-f');
          const page = pageArgIdx >= 0 ? args[pageArgIdx + 1] : '1';
          if (page === '1') {
            return cb(null, {
              stdout:
                'As shown in Figure 1.2, thermodynamics governs energy transfer across closed systems. ' +
                'This detailed textbook explanation continues with conservation laws, entropy, enthalpy, and specific heat capacity across multiple paragraphs of instructional prose for students.',
              stderr: '',
            });
          }
          if (page === '2') {
            return cb(null, { stdout: 'Figure 2.1: Cell.', stderr: '' });
          }
          if (page === '3') {
            return cb(null, {
              stdout:
                'Page 3 has plenty of prose text alongside a substantial 640x480 embedded diagram that must be transcribed.',
              stderr: '',
            });
          }
          return cb(null, { stdout: 'Tiny', stderr: '' });
        }
        return cb(null, { stdout: '', stderr: '' });
      },
    );

    const plan = await createExtractionPlan(
      '/tmp/sample.pdf',
      'application/pdf',
      '/tmp',
    );
    expect(plan.totalPages).toBe(4);

    const [p1, p2, p3, p4] = await Promise.all([
      plan.getPage(1),
      plan.getPage(2),
      plan.getPage(3),
      plan.getPage(4),
    ]);

    expect(p1.needsVisualTranscription).toBe(false);
    expect(p2.needsVisualTranscription).toBe(true);
    expect(p3.needsVisualTranscription).toBe(true);
    expect(p4.needsVisualTranscription).toBe(true);
    // pdfimages -list was invoked once for the whole PDF, not 4 times
    const pdfimagesCalls = mockExecFile.mock.calls.filter(
      (c) => c[0] === 'pdfimages',
    );
    expect(pdfimagesCalls).toHaveLength(1);
  });

  it('batches question hashes, embeddings, and concurrent semantic duplicate checks (with benchmark)', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const topicId = '33333333-3333-4333-8333-333333333333';
    const docId = '22222222-2222-4222-8222-222222222222';
    const chunkId = '44444444-4444-4444-8444-444444444444';

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'short-answer',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 5,
    };
    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: orgId,
      requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      document_id: docId,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k-bench',
      configuration: { generation: g },
      retry_count: 0,
    };

    const generatedItems = Array.from({ length: 5 }, (_, i) => ({
      question: `Explain concept ${i + 1}?`,
      answer: `Answer ${i + 1}.`,
      explanation: `Explanation ${i + 1}.`,
      options: [],
      correctOptions: [],
      chunkIds: [chunkId],
      topicIds: [topicId],
    }));

    const embedLatencyMs = 25;
    const dupLatencyMs = 30;
    let activeDupChecks = 0;
    let maxDupChecks = 0;
    let savedSeq = 0;

    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Physics'],
        documentTopicIds: [topicId],
      }),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content: 'Thermodynamics and motion.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
      saveGeneratedQuestion: jest.fn(async () => {
        savedSeq++;
        return `00000000-0000-4000-8000-00000000000${savedSeq}`;
      }),
    } as unknown as QuestionsRepository;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.01),
        provider: 'deepinfra',
        model: 'BAAI/bge-large-en-v1.5',
        spaceId: 'shared-512',
        dimensions: 512,
      }),
      embedBatch: jest.fn(async (_task: 'embedding', texts: string[]) => {
        await new Promise((r) => setTimeout(r, embedLatencyMs));
        return texts.map(() => ({
          vector: Array(512).fill(0.02),
          provider: 'deepinfra',
          model: 'BAAI/bge-large-en-v1.5',
          spaceId: 'shared-512',
          dimensions: 512,
        }));
      }),
      structured: jest
        .fn()
        .mockResolvedValueOnce({
          model: 'test/llm',
          inputTokens: 120,
          outputTokens: 80,
          value: { questions: generatedItems },
        })
        .mockResolvedValueOnce({
          model: 'test/llm',
          inputTokens: 80,
          outputTokens: 20,
          value: {
            results: generatedItems.map((_, index) => ({
              index,
              supported: true,
            })),
          },
        }),
    } as unknown as Models;

    const findByHashes = jest.fn().mockResolvedValue(new Map<string, string>());
    const duplicates = {
      findByHashes,
      findByHash: jest.fn(),
      equivalent: jest.fn(async () => {
        activeDupChecks++;
        maxDupChecks = Math.max(maxDupChecks, activeDupChecks);
        await new Promise((r) => setTimeout(r, dupLatencyMs));
        activeDupChecks--;
        return { reviewedHashes: [] };
      }),
    } as unknown as Duplicates;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );

    const prevBatchSize = config.AI_GENERATION_BATCH_SIZE;
    config.AI_GENERATION_BATCH_SIZE = 5;
    let result: Record<string, unknown>;
    const t0 = performance.now();
    try {
      result = await service.generate(job, 'lease-1');
    } finally {
      config.AI_GENERATION_BATCH_SIZE = prevBatchSize;
    }
    const elapsedMs = Math.round(performance.now() - t0);
    const sequentialBaselineMs = 5 * embedLatencyMs + 5 * dupLatencyMs;

    expect((result.questionIds as string[]).length).toBe(5);
    expect(findByHashes).toHaveBeenCalledTimes(1);
    expect(duplicates.findByHash).not.toHaveBeenCalled();
    expect(models.embedBatch).toHaveBeenCalledTimes(1);
    expect(maxDupChecks).toBeGreaterThan(1);
    expect(elapsedMs).toBeLessThan(sequentialBaselineMs);
    console.info(
      `[Benchmark] Question generation (5 items): optimised=${elapsedMs}ms (maxDupConcurrency=${maxDupChecks}) vs sequential_embed+dup_baseline=${sequentialBaselineMs}ms`,
    );
  });

  it('runs student Q&A prechecks concurrently and moves optional persistence off the synchronous path', async () => {
    const actor: Actor = {
      userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      organisationId: '11111111-1111-4111-8111-111111111111',
      branchId: null,
      role: 'student',
      permissions: ['ai_read', 'ai_chat'],
    };
    const docId = '22222222-2222-4222-8222-222222222222';
    const chunkId = '44444444-4444-4444-8444-444444444444';

    let backgroundPersisted = false;
    const repo = {
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Physics'],
        documentTopicIds: ['33333333-3333-4333-8333-333333333333'],
      }),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content: 'Energy cannot be created or destroyed.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
    } as unknown as QuestionsRepository;

    const ragRepo = {
      findExactReusedAnswer: jest.fn().mockResolvedValue(undefined),
      findSemanticAnswerCandidates: jest.fn().mockResolvedValue([]),
      saveStudentAskedPair: jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 80));
        backgroundPersisted = true;
      }),
    } as unknown as RagRepository;

    const models = {
      embed: jest.fn(async (_task: 'embedding', text: string) => {
        if (text.startsWith('Energy cannot')) {
          await new Promise((r) => setTimeout(r, 80));
        }
        return {
          vector: Array(512).fill(0.01),
          provider: 'deepinfra',
          model: 'test',
          spaceId: 'shared-512',
          dimensions: 512,
        };
      }),
      structured: jest
        .fn()
        .mockResolvedValueOnce({
          model: 'test/chat',
          inputTokens: 40,
          outputTokens: 20,
          value: {
            answer: 'Energy cannot be created or destroyed.',
            evidence: [
              {
                chunkId,
                quote: 'Energy cannot be created or destroyed.',
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          model: 'test/grounding',
          inputTokens: 30,
          outputTokens: 15,
          value: {
            supported: true,
            general: {
              question: 'Energy cannot be created or destroyed.',
              answer: 'Energy cannot be created or destroyed.',
            },
          },
        }),
    } as unknown as Models;

    const jobs = {
      checkOrgDailyBudget: jest.fn().mockResolvedValue(undefined),
    } as unknown as JobsService;

    const service = new ChatService(repo, ragRepo, models, {} as Storage, jobs);

    const t0 = performance.now();
    const res = await service.answer(actor, {
      documentIds: [docId],
      question: 'What does conservation of energy state?',
    });
    const elapsedMs = Math.round(performance.now() - t0);

    expect(res.grounded).toBe(true);
    expect(res.reused).toBe(false);
    // materials() was called only once (redundant second call removed)
    expect(repo.materials).toHaveBeenCalledTimes(1);
    // Response returned before background persistence completed
    expect(backgroundPersisted).toBe(false);
    expect(elapsedMs).toBeLessThan(70);

    await new Promise((r) => setTimeout(r, 220));
    expect(ragRepo.saveStudentAskedPair).toHaveBeenCalledTimes(1);
    expect(backgroundPersisted).toBe(true);
  });

  it('retries transient 429 rate limits, enforces job token budgets, and records request/token/cost metrics', async () => {
    process.env.DEEPINFRA_KEY = 'test-key';
    const registry = validateRegistry(
      {
        providers: {
          deepinfra: {
            type: 'openai',
            endpoint: 'https://api.deepinfra.com/v1/openai',
            credentialEnv: 'DEEPINFRA_KEY',
          },
        },
        models: {
          chat: {
            provider: 'deepinfra',
            id: 'google/gemma-4-26b-a4b-it',
            capabilities: ['generation', 'vision'],
            pricing: [0.1, 0.2],
          },
          embed: {
            provider: 'deepinfra',
            id: 'BAAI/bge-large-en-v1.5',
            capabilities: ['embedding'],
            spaceId: 'shared-512',
            dimensions: [512],
            pricing: [0.01, 0],
          },
        },
        defaultGeneration: ['chat'],
        routes: { embedding: ['embed'] },
      },
      { env: { DEEPINFRA_KEY: 'test-key' }, requireNonZeroPricing: true },
    );

    let attempts = 0;
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const u = url instanceof Request ? url.url : url.toString();
      if (u.endsWith('/embeddings')) {
        attempts++;
        if (attempts === 1) {
          return {
            ok: false,
            status: 429,
            json: async () => ({ error: { code: 'rate_limit' } }),
          } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            data: [{ index: 0, embedding: Array(512).fill(0.1) }],
            usage: { prompt_tokens: 25 },
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{ finish_reason: 'stop', message: { content: 'OK' } }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
      } as Response;
    });

    const router = new ModelRouter(registry);
    let snapshotInsideScope: ReturnType<typeof getUsageSnapshot>;
    const outcome = await withJobUsage(
      async () => {
        await router.embed('embedding', 'hello world');
        await router.generate(
          'chat',
          { instruction: 'Answer', data: 'Hi' },
          (t) => t,
        );
        snapshotInsideScope = getUsageSnapshot();
        return { ok: true };
      },
      0,
      0,
      100000,
      1.0,
    );

    expect(attempts).toBe(2);
    expect(outcome.error).toBeUndefined();
    expect(snapshotInsideScope!).toMatchObject({
      providerRequests: 3,
      embeddingRequests: 2,
      inferenceRequests: 1,
      embeddingTokens: 61,
      inferenceInputTokens: 100,
      inferenceOutputTokens: 20,
      inputTokens: 161,
      outputTokens: 20,
    });
    expect(snapshotInsideScope!.estimatedUsd).toBeGreaterThan(0);

    // Budget enforcement: tiny token limit rejects before provider call
    const budgetOutcome = await withJobUsage(
      async () => {
        await router.embed('embedding', 'hello world');
        return { ok: true };
      },
      99990,
      0,
      100000,
      1.0,
    );
    expect(budgetOutcome.error).toBeInstanceOf(HttpException);
    expect((budgetOutcome.error as HttpException).getStatus()).toBe(429);
  });
});
