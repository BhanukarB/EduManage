import { performance } from 'node:perf_hooks';
import { QuestionsService } from '../src/modules/questions/questions.service';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Duplicates } from '../src/modules/questions/duplicates';
import type { Storage } from '../src/modules/documents/storage';
import type { Models } from '../src/modules/providers/models';
import { InferenceFailureException } from '../src/modules/providers/model-router';
import { OpenAIAdapter } from '../src/modules/providers/adapters';
import { buildSourceGroups } from '../src/modules/questions/source-groups';
import { getQuestionTypeJsonSchema } from '../src/modules/questions/question-schemas';
import { config } from '../src/modules/common/config';
import type { Chunk, Generation, Job } from '../src/modules/common/contracts';

function make79Chunks(docId: string): Chunk[] {
  const chunks: Chunk[] = [];
  for (let i = 0; i < 79; i++) {
    const page = Math.min(18, Math.floor((i * 18) / 79) + 1);
    chunks.push({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      document_id: docId,
      page_number: page,
      content: `Page ${page} educational passage #${i + 1} covering distinct curriculum concept ${i + 1}.`,
      chunk_type: 'text',
      metadata: {},
    });
  }
  return chunks;
}

function makeJob(g: Generation, orgId: string): Job {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    organisation_id: orgId,
    requested_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    document_id: g.documentIds[0] ?? null,
    job_type: 'question-generation',
    status: 1,
    idempotency_key: 'redesign-test',
    configuration: { generation: g },
    retry_count: 0,
  };
}

describe('Question Generation Pipeline Redesign', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const docId = '22222222-2222-4222-8222-222222222222';
  const topicId = '33333333-3333-4333-8333-333333333333';
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('uses configurable defaults (batchSize=2, concurrency=3, sourceGroupSize=4)', () => {
    expect(config.AI_GENERATION_BATCH_SIZE).toBe(2);
    expect(config.AI_GENERATION_CONCURRENCY).toBe(3);
    expect(config.AI_SOURCE_GROUP_SIZE).toBe(4);
    expect(config.AI_RETRIEVAL_LIMIT).toBe(8);
  });

  it('separates document-wide retrieval from student RAG and covers an 18-page 79-chunk PDF', async () => {
    const allChunks = make79Chunks(docId);
    const groups = buildSourceGroups(allChunks, 'mcq', 4);
    expect(groups).toHaveLength(20); // ceil(79 / 4)

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 10,
    };
    const job = makeJob(g, orgId);

    const savedQuestions: Array<{
      question: string;
      answer: string;
      correctOptions: string[];
      sources: Chunk[];
    }> = [];
    const seenPages = new Set<number>();
    let activeGen = 0;
    let maxConcurrentGen = 0;
    let genSeq = 0;

    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Science'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Science' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      chunks: jest.fn(), // Student RAG method must NOT be called
      documentChunks: jest.fn().mockResolvedValue(allChunks),
      saveGeneratedQuestion: jest.fn(
        async (
          _job,
          _lease,
          _g,
          q,
          _hash,
          _vec,
          _eq,
          _model,
          _topics,
          sources,
        ) => {
          savedQuestions.push({
            question: q.question,
            answer: q.answer,
            correctOptions: q.correctOptions,
            sources,
          });
          return `00000000-0000-4000-9000-${String(savedQuestions.length).padStart(12, '0')}`;
        },
      ),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const models = {
      embed: jest.fn(),
      embedBatch: jest.fn(async (_task: 'embedding', texts: string[]) =>
        texts.map((_, idx) => ({
          vector: [idx + 1, 0.5, ...Array(510).fill(0)],
          provider: 'mock',
          model: 'embed-mock',
          spaceId: 'mock-512',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionGeneration') {
          activeGen++;
          maxConcurrentGen = Math.max(maxConcurrentGen, activeGen);
          await new Promise((r) => setTimeout(r, 15));
          activeGen--;

          const payload = JSON.parse(prompt.data) as {
            sources: Array<{ id: string; page: number }>;
          };
          for (const s of payload.sources) seenPages.add(s.page);

          const batchIdx = genSeq++;
          return {
            model: 'mock/llm',
            inputTokens: 150,
            outputTokens: 90,
            value: {
              questions: payload.sources.slice(0, 2).map((src, i) => ({
                question: `How does topic ${batchIdx}-${i} on page ${src.page} explain ${src.id}?`,
                options: [
                  `Correct ${batchIdx}-${i}`,
                  'Distractor A',
                  'Distractor B',
                  'Distractor C',
                ],
                correctIndex: 0,
                explanation: `Derived from ${src.id} on page ${src.page}.`,
                sources: [src.id],
              })),
            },
          };
        }
        const payload = JSON.parse(prompt.data) as {
          items: Array<{ index: number }>;
        };
        return {
          model: 'mock/llm',
          inputTokens: 40,
          outputTokens: 15,
          value: {
            results: payload.items.map((item) => ({
              index: item.index,
              supported: true,
            })),
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const res = await service.generate(job, 'lease-1');

    expect(repo.chunks).not.toHaveBeenCalled();
    expect(repo.documentChunks).toHaveBeenCalledWith(orgId, [docId]);
    expect(res.questionIds).toHaveLength(10);
    expect(maxConcurrentGen).toBe(3); // 3 concurrent generation requests
    // Verify wide page coverage across the 18-page PDF (not stuck on pages 1-2)
    expect(Math.max(...seenPages)).toBeGreaterThanOrEqual(12);
    expect(seenPages.size).toBeGreaterThanOrEqual(5);
    // Verify server-side derivation of answer & correctOptions from correctIndex
    expect(savedQuestions[0].answer).toBe(savedQuestions[0].correctOptions[0]);
    expect(savedQuestions[0].sources.length).toBeGreaterThan(0);
  });

  it('sends provider-native json_schema response_format when configured on OpenAIAdapter', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          { finish_reason: 'stop', message: { content: '{"questions":[]}' } },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
    });
    global.fetch = fetchMock;

    const adapter = new OpenAIAdapter({
      type: 'openai',
      enabled: true,
      endpoint: 'https://api.example.com/v1',
    });
    const jsonSchema = getQuestionTypeJsonSchema('mcq');
    await adapter.generate(
      {
        provider: 'test',
        id: 'gpt-test',
        capabilities: ['generation'],
        inputLimit: 16000,
        outputLimit: 3000,
        pricing: [0, 0],
        outputTokenParam: 'max_tokens',
        sendDimensions: true,
        structuredOutput: 'json_schema',
      },
      {
        instruction: 'Generate MCQs',
        data: '{}',
        responseFormat: 'json',
        jsonSchema,
      },
      new AbortController().signal,
    );

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'question_generation_mcq',
        strict: true,
        schema: jsonSchema.schema,
      },
    });
  });

  it('preserves partial valid candidates, tracks sanitised rejection counters, and continues across unused source groups after stalled attempts', async () => {
    const chunks: Chunk[] = Array.from({ length: 16 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      document_id: docId,
      page_number: i + 1,
      content: `Page ${i + 1} content for testing partial recovery.`,
      chunk_type: 'text',
      metadata: {},
    }));

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 4,
    };
    const job = makeJob(g, orgId);
    let savedSeq = 0;

    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['History'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'History' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      documentChunks: jest.fn().mockResolvedValue(chunks),
      saveGeneratedQuestion: jest.fn(async () => {
        savedSeq += 1;
        return `00000000-0000-4000-a000-${String(savedSeq).padStart(12, '0')}`;
      }),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    let callIdx = 0;
    const models = {
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) =>
        texts.map((_, i) => ({
          vector: [i + 1, ...Array(511).fill(0)],
          provider: 'mock',
          model: 'embed',
          spaceId: 's',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionValidation') {
          const payload = JSON.parse(prompt.data) as {
            items: Array<{
              index: number;
              question: string;
            }>;
          };
          return {
            model: 'mock/llm',
            inputTokens: 10,
            outputTokens: 5,
            value: {
              results: payload.items.map((item) => ({
                index: item.index,
                supported: !item.question.includes('Unsupported'),
              })),
            },
          };
        }

        callIdx += 1;
        // Call 1: 1 valid + 1 malformed (missing correctIndex) in same batch of 2
        if (callIdx === 1) {
          return {
            model: 'mock/llm',
            inputTokens: 50,
            outputTokens: 40,
            value: {
              questions: [
                {
                  question: 'Valid recovered Q1?',
                  options: ['Opt A', 'Opt B'],
                  correctIndex: 0,
                  explanation: 'Exp 1',
                  sources: ['C1'],
                },
                {
                  question: 'Malformed Q without index',
                  options: ['X', 'Y'],
                  sources: ['C1'],
                },
              ],
            },
          };
        }
        // Call 2: 1 invalid source
        if (callIdx === 2) {
          return {
            model: 'mock/llm',
            inputTokens: 50,
            outputTokens: 40,
            value: {
              questions: [
                {
                  question: 'Hallucinated source Q?',
                  options: ['A', 'B'],
                  correctIndex: 0,
                  explanation: 'Exp',
                  sources: ['C999'],
                },
              ],
            },
          };
        }
        // Calls 3 & 4: two consecutive stalled/failed attempts while unused groups remain
        if (callIdx === 3) {
          return {
            model: 'mock/llm',
            inputTokens: 20,
            outputTokens: 5,
            value: { questions: [] }, // insufficientContent
          };
        }
        if (callIdx === 4) {
          throw new InferenceFailureException(
            'invalid_output',
            'Inference failed: invalid output',
          );
        }
        // Call 5+: valid replacement questions from unused groups
        return {
          model: 'mock/llm',
          inputTokens: 50,
          outputTokens: 40,
          value: {
            questions: [
              {
                question: `Valid replacement Q-${callIdx}?`,
                options: ['Yes', 'No'],
                correctIndex: 0,
                explanation: 'Exp',
                sources: ['C1'],
              },
            ],
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const logSpy = jest
      .spyOn((service as unknown as { log: { log: jest.Mock } }).log, 'log')
      .mockImplementation(() => undefined);

    const res = await service.generate(job, 'lease-1');

    expect(res.questionIds).toHaveLength(4);
    expect(res.rejections).toMatchObject({
      invalidSchema: expect.any(Number),
      invalidSource: expect.any(Number),
      insufficientContent: 1,
    });
    expect(
      (res.rejections as { invalidSchema: number }).invalidSchema,
    ).toBeGreaterThanOrEqual(2);
    expect(
      (res.rejections as { invalidSource: number }).invalidSource,
    ).toBeGreaterThanOrEqual(1);

    const perfLog = logSpy.mock.calls.find(
      (c) =>
        (c[0] as { event?: string })?.event ===
        'question_generation_performance',
    )?.[0] as Record<string, unknown>;
    expect(perfLog.generatedCount).toBe(4);
    expect(perfLog.reusedCount).toBe(0);
    expect(perfLog.totalAvailable).toBe(4);
  });

  it('detects concurrent duplicates across parallel batches in the same wave and generates replacements', async () => {
    const chunks: Chunk[] = Array.from({ length: 12 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      document_id: docId,
      page_number: i + 1,
      content: `Page ${i + 1} content.`,
      chunk_type: 'text',
      metadata: {},
    }));

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 3,
    };
    const job = makeJob(g, orgId);
    let savedSeq = 0;

    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Math'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Math' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      documentChunks: jest.fn().mockResolvedValue(chunks),
      saveGeneratedQuestion: jest.fn(async () => {
        savedSeq += 1;
        return `00000000-0000-4000-b000-${String(savedSeq).padStart(12, '0')}`;
      }),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    let genCall = 0;
    const models = {
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) =>
        texts.map((text) => ({
          // Near-identical vector for paraphrased duplicate questions
          vector: text.includes('Pythagorean theorem')
            ? [1, 0, ...Array(510).fill(0)]
            : [Math.random(), 1, ...Array(510).fill(0)],
          provider: 'mock',
          model: 'embed',
          spaceId: 's',
          dimensions: 512,
        })),
      ),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionValidation') {
          const payload = JSON.parse(prompt.data) as {
            items: Array<{ index: number }>;
          };
          return {
            model: 'mock/llm',
            inputTokens: 10,
            outputTokens: 5,
            value: {
              results: payload.items.map((item) => ({
                index: item.index,
                supported: true,
              })),
            },
          };
        }
        genCall += 1;
        // First 2 concurrent batches in Wave 1 produce semantically duplicate Pythagorean questions
        if (genCall <= 2) {
          return {
            model: 'mock/llm',
            inputTokens: 40,
            outputTokens: 30,
            value: {
              questions: [
                {
                  question:
                    genCall === 1
                      ? 'What does the Pythagorean theorem state about right triangles?'
                      : 'What does the Pythagorean theorem state for right triangles?',
                  options: ['a^2 + b^2 = c^2', 'a + b = c'],
                  correctIndex: 0,
                  explanation: 'Right triangle theorem.',
                  sources: ['C1'],
                },
              ],
            },
          };
        }
        return {
          model: 'mock/llm',
          inputTokens: 40,
          outputTokens: 30,
          value: {
            questions: [
              {
                question: `Distinct math question ${genCall}?`,
                options: ['42', '24'],
                correctIndex: 0,
                explanation: 'Distinct.',
                sources: ['C1'],
              },
            ],
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const res = await service.generate(job, 'lease-1');

    expect(res.questionIds).toHaveLength(3);
    expect(
      (res.rejections as { duplicateQuestion: number }).duplicateQuestion,
    ).toBeGreaterThanOrEqual(1);
  });

  it('benchmarks redesigned concurrent pipeline vs sequential baseline on an 18-page 79-chunk PDF (10 MCQs)', async () => {
    const allChunks = make79Chunks(docId);
    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 10,
    };

    const llmGenLatencyMs = 80;
    const llmValLatencyMs = 20;
    const embedLatencyMs = 15;
    const dupLatencyMs = 15;

    let savedSeq = 0;
    const repo = {
      checkpoint: jest.fn().mockResolvedValue(undefined),
      materials: jest.fn().mockResolvedValue({
        topicNames: ['Biology'],
        documentTopicIds: [topicId],
      }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Biology' }]),
      reusable: jest.fn().mockResolvedValue([]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([]),
      documentChunks: jest.fn().mockResolvedValue(allChunks),
      saveGeneratedQuestion: jest.fn(async () => {
        savedSeq += 1;
        return `00000000-0000-4000-c000-${String(savedSeq).padStart(12, '0')}`;
      }),
    } as unknown as QuestionsRepository;

    const duplicates = {
      findByHashes: jest.fn().mockResolvedValue(new Map()),
      equivalent: jest.fn(async () => {
        await new Promise((r) => setTimeout(r, dupLatencyMs));
        return { reviewedHashes: [] };
      }),
    } as unknown as Duplicates;

    let genSeq = 0;
    const models = {
      embedBatch: jest.fn(async (_t: 'embedding', texts: string[]) => {
        await new Promise((r) => setTimeout(r, embedLatencyMs));
        return texts.map((_, i) => ({
          vector: [i + 1, ...Array(511).fill(0)],
          provider: 'mock',
          model: 'embed',
          spaceId: 's',
          dimensions: 512,
        }));
      }),
      structured: jest.fn(async (task: string, prompt: { data: string }) => {
        if (task === 'questionGeneration') {
          await new Promise((r) => setTimeout(r, llmGenLatencyMs));
          const payload = JSON.parse(prompt.data) as {
            sources: Array<{ id: string; page: number }>;
          };
          const seq = genSeq++;
          return {
            model: 'mock/llm',
            inputTokens: 120,
            outputTokens: 80,
            value: {
              questions: payload.sources.slice(0, 2).map((src, i) => ({
                question: `What principle ${seq}-${i} is taught in ${src.id} on page ${src.page}?`,
                options: ['Option A', 'Option B', 'Option C', 'Option D'],
                correctIndex: 0,
                explanation: `Page ${src.page}`,
                sources: [src.id],
              })),
            },
          };
        }
        await new Promise((r) => setTimeout(r, llmValLatencyMs));
        const payload = JSON.parse(prompt.data) as {
          items: Array<{ index: number }>;
        };
        return {
          model: 'mock/llm',
          inputTokens: 30,
          outputTokens: 10,
          value: {
            results: payload.items.map((item) => ({
              index: item.index,
              supported: true,
            })),
          },
        };
      }),
    } as unknown as Models;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const t0 = performance.now();
    const res = await service.generate(makeJob(g, orgId), 'lease-bench');
    const redesignedMs = Math.round(performance.now() - t0);

    // Sequential 10-question baseline (5 sequential gen calls + 5 val + 10 embeds + 10 dup checks)
    const sequentialBaselineMs =
      5 * llmGenLatencyMs +
      5 * llmValLatencyMs +
      10 * embedLatencyMs +
      10 * dupLatencyMs;

    console.info(
      `[Benchmark] 10 MCQs on 18-page/79-chunk PDF: redesigned=${redesignedMs}ms (${(res.questionIds as string[]).length}/10 valid) vs sequential_baseline=${sequentialBaselineMs}ms`,
    );

    expect((res.questionIds as string[]).length).toBe(10);
    expect(redesignedMs).toBeLessThan(sequentialBaselineMs);
  });
});
