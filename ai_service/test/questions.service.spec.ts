import { QuestionsService } from '../src/modules/questions/questions.service';
import {
  QuestionsRepository,
  questionHash,
} from '../src/modules/questions/questions.repository';
import {
  questionTypeToCode,
  formatQuestionRow,
  type Generation,
  type Job,
  type Question,
} from '../src/modules/common/contracts';
import type { Actor } from '../src/modules/common/context';
import type { Database } from '../src/modules/common/database';
import type { Models } from '../src/modules/providers/models';
import type { Storage } from '../src/modules/documents/storage';
import type { Duplicates } from '../src/modules/questions/duplicates';

describe('QuestionsService & QuestionsRepository', () => {
  const actor: Actor = {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    organisationId: '11111111-1111-4111-8111-111111111111',
    branchId: null,
    role: 'org_admin',
    permissions: ['ai_read', 'ai_manage', 'ai_verify'],
  };

  const docId = '22222222-2222-4222-8222-222222222222';
  const topicId = '33333333-3333-4333-8333-333333333333';
  const chunkId = '44444444-4444-4444-8444-444444444444';

  it('maps question_type between string enum and integer code cleanly', () => {
    expect(questionTypeToCode('mcq')).toBe(1);
    expect(questionTypeToCode('diagram-based')).toBe(8);
    expect(formatQuestionRow({ id: '1', question_type: 5 }).question_type).toBe(
      'short-answer',
    );
  });

  it('returns existing questions immediately without enqueuing a job or calling LLM when count is satisfied', async () => {
    const existing = [
      { id: 'q1', question: 'Q1', answer: 'A1', question_type: 'mcq' },
      { id: 'q2', question: 'Q2', answer: 'A2', question_type: 'mcq' },
    ] as unknown as Question[];

    const repo = {
      checkpoint: jest.fn(),
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: ['Algebra'], documentTopicIds: [] }),
      reusable: jest.fn().mockResolvedValue(existing),
      enqueue: jest.fn(),
    } as unknown as QuestionsRepository;

    const service = new QuestionsService(
      {} as Duplicates,
      repo,
      {} as Models,
      {} as Storage,
    );

    const g: Generation = {
      documentIds: [],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 2,
    };

    const res = await service.request(actor, g);
    expect(res).toEqual({ questions: existing });
    expect(repo.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['Which river crosses Egypt?', [], false],
    ['How does the Node.js event loop work?', ['Acids donate protons.'], false],
    ['What does an acid donate?', ['An acid donates a proton.'], true],
  ] as const)(
    'checks verified NCERT candidates against the selected chemistry material: %s',
    async (question, evidence, supported) => {
      const candidate = {
        id: 'existing',
        question,
        answer: 'A proton',
        explanation: 'Acids donate protons.',
        sources: [{ documentId: docId }],
      };
      const repo = {
        materials: jest.fn().mockResolvedValue({
          topicNames: ['Acids'],
          documentTopicIds: [topicId],
        }),
        reusable: jest.fn().mockResolvedValue([candidate]),
        findRelevantChunksForQuestion: jest
          .fn()
          .mockResolvedValue(evidence.map((content) => ({ content }))),
        enqueue: jest.fn().mockResolvedValue('fresh'),
      };
      const structured = jest
        .fn()
        .mockResolvedValue({ value: { results: [{ index: 0, supported }] } });
      const service = new QuestionsService(
        {} as Duplicates,
        repo as unknown as QuestionsRepository,
        { structured } as unknown as Models,
        {} as Storage,
      );
      const result = await service.request(actor, {
        documentIds: [docId],
        topicIds: [topicId],
        count: 1,
        gradeLevel: '10',
        questionType: 'short-answer',
        language: 'en',
        difficulty: 'medium',
      });
      expect(result).toEqual(
        supported ? { questions: [candidate] } : { jobId: 'fresh' },
      );
      if (evidence.length) {
        expect(structured).toHaveBeenCalledWith(
          'questionValidation',
          expect.objectContaining({
            instruction: expect.stringContaining('Acids'),
            data: expect.stringContaining(candidate.explanation),
          }),
          expect.anything(),
        );
      } else {
        expect(structured).not.toHaveBeenCalled();
      }
    },
  );

  it('reuses cross-document topic questions, validates them in batch, and generates only the shortfall', async () => {
    const reusedDirect = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        question: 'What is the unit of resistance?',
        answer: 'Ohm',
        sources: [{ documentId: docId }],
      },
    ] as unknown as Question[];
    const crossCandidate = {
      id: '00000000-0000-4000-8000-000000000002',
      question: 'What is Ohm’s law?',
      answer: 'V = IR',
    } as Question;

    const g: Generation = {
      documentIds: [docId],
      topicIds: [],
      questionType: 'short-answer',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 3,
    };

    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: actor.organisationId,
      requested_by: actor.userId,
      document_id: docId,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k',
      configuration: { generation: g },
      retry_count: 0,
    };

    const saveGeneratedQuestion = jest
      .fn()
      .mockResolvedValue('00000000-0000-4000-8000-000000000003');
    const saveCrossDocumentMappings = jest.fn().mockResolvedValue(undefined);
    const repo = {
      checkpoint: jest.fn(),
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: [], documentTopicIds: [topicId] }),
      topicNamesByIds: jest
        .fn()
        .mockResolvedValue([{ id: topicId, name: 'Ohm’s law' }]),
      reusable: jest.fn().mockResolvedValue(reusedDirect),
      findRelevantChunksForQuestion: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          content:
            'Ohm’s law states that voltage equals current times resistance, measured in ohms. At 2 A and 3 ohms the voltage is 6 V.',
        },
      ]),
      crossDocumentCandidates: jest.fn().mockResolvedValue([crossCandidate]),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content:
            'Ohm’s law states that voltage equals current times resistance, measured in ohms. At 2 A and 3 ohms the voltage is 6 V.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
      saveCrossDocumentMappings,
      saveGeneratedQuestion,
    } as unknown as QuestionsRepository;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.02),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
      structured: jest
        .fn()
        .mockResolvedValueOnce({
          value: { results: [{ index: 0, supported: true }] },
        })
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 30,
          outputTokens: 5,
          value: { results: [{ index: 0, supported: true }] },
        })
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 100,
          outputTokens: 40,
          value: {
            questions: [
              {
                question: 'Calculate the voltage at 2 A and 3 ohms.',
                answer: '6 V',
                explanation: '2 times 3 is 6',
                options: [],
                correctOptions: [],
                chunkIds: [chunkId],
                topicIds: [],
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 20,
          outputTokens: 5,
          value: { results: [{ index: 0, supported: true }] },
        }),
    } as unknown as Models;

    const duplicates = {
      findByHash: jest.fn().mockResolvedValue(undefined),
      equivalent: jest.fn().mockResolvedValue({ reviewedHashes: [] }),
    } as unknown as Duplicates;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const result = await service.generate(job, 'lease-1');

    expect((result.questionIds as string[]).length).toBe(3);
    expect(saveCrossDocumentMappings).toHaveBeenCalledTimes(1);
    expect(saveGeneratedQuestion).toHaveBeenCalledWith(
      job,
      'lease-1',
      g,
      expect.objectContaining({
        question: 'Calculate the voltage at 2 A and 3 ohms.',
      }),
      expect.any(String),
      expect.objectContaining({ spaceId: 'test-512' }),
      undefined,
      'google.gemma-4-e2b',
      [topicId],
      expect.any(Array),
      [],
    );
  });

  it('skips embedding generation when exact content hash already exists', async () => {
    const existingId = '00000000-0000-4000-8000-000000000009';
    const g: Generation = {
      documentIds: [],
      topicIds: [topicId],
      questionType: 'short-answer',
      difficulty: 'easy',
      gradeLevel: '10',
      language: 'en',
      count: 1,
    };
    const job: Job = {
      id: '99999999-9999-4999-8999-999999999999',
      organisation_id: actor.organisationId,
      requested_by: actor.userId,
      document_id: null,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k2',
      configuration: { generation: g },
      retry_count: 0,
    };

    const repo = {
      checkpoint: jest.fn(),
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: ['Physics'], documentTopicIds: [] }),
      reusable: jest.fn().mockResolvedValue([]),
      saveGeneratedQuestion: jest.fn().mockResolvedValue(existingId),
    } as unknown as QuestionsRepository;

    const models = {
      embed: jest.fn(),
      structured: jest
        .fn()
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 50,
          outputTokens: 20,
          value: {
            questions: [
              {
                question: 'Q?',
                answer: 'A.',
                explanation: '',
                options: [],
                correctOptions: [],
                chunkIds: [],
                topicIds: [topicId],
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          value: { results: [{ index: 0, supported: true }] },
        }),
    } as unknown as Models;

    const duplicates = {
      findByHash: jest.fn().mockResolvedValue(existingId),
      equivalent: jest.fn(),
    } as unknown as Duplicates;

    const service = new QuestionsService(
      duplicates,
      repo,
      models,
      {} as Storage,
    );
    const result = await service.generate(job, 'lease-1');

    expect(result.questionIds).toEqual([existingId]);
    expect(models.embed).not.toHaveBeenCalled();
    expect(duplicates.equivalent).not.toHaveBeenCalled();
  });

  it('finishes with validated partial results when the source is exhausted', async () => {
    const g: Generation = {
      documentIds: [],
      topicIds: [topicId],
      questionType: 'short-answer',
      difficulty: 'easy',
      gradeLevel: '10',
      language: 'en',
      count: 2,
    };
    const job = {
      organisation_id: actor.organisationId,
      configuration: { generation: g },
      result: { generatedIds: ['persisted'], reusedIds: [] },
    } as unknown as Job;
    const repo = {
      materials: jest
        .fn()
        .mockResolvedValue({ topicNames: ['Physics'], documentTopicIds: [] }),
      reusable: jest
        .fn()
        .mockResolvedValueOnce([{ id: 'persisted' }])
        .mockResolvedValueOnce([]),
      checkpoint: jest.fn(),
      saveGeneratedQuestion: jest.fn(),
    };
    const models = {
      structured: jest.fn().mockResolvedValue({ value: { questions: [] } }),
    };
    const service = new QuestionsService(
      {} as Duplicates,
      repo as unknown as QuestionsRepository,
      models as unknown as Models,
      {} as Storage,
    );
    expect(await service.generate(job, 'lease')).toMatchObject({
      requestedCount: 2,
      totalAvailable: 1,
      generatedCount: 1,
      questionIds: ['persisted'],
      partialCompletionReason: expect.any(String),
    });
    expect(repo.saveGeneratedQuestion).not.toHaveBeenCalled();
  });

  it('publishes a verified non-sensitive question to the shared repository', async () => {
    const privateId = '55555555-5555-4555-8555-555555555555';
    const sharedId = '66666666-6666-4666-8666-666666666666';

    const db = {
      tenant: jest.fn().mockResolvedValueOnce({
        id: privateId,
        question: 'What is gravity?',
        answer: 'Force of attraction between masses.',
        explanation: 'Newton law of gravitation',
        options: null,
        question_type: 5,
        difficulty: 'easy',
        grade_level: '8',
        language: 'en',
        verification_status: 1,
        origin: 'teacher-created',
      }),
      write: jest.fn(async (cb) => {
        const trx = jest.fn((table: string) => {
          if (table === 'ai.questions') {
            return {
              insert: () => ({
                onConflict: () => ({ ignore: async () => undefined }),
              }),
              where: () => ({ first: async () => ({ id: sharedId }) }),
            };
          }
          if (table === 'ai.question_topics') {
            return {
              where: () => ({ select: async () => [{ topic_id: topicId }] }),
              insert: () => ({
                onConflict: () => ({ ignore: async () => undefined }),
              }),
            };
          }
          return {};
        });
        return cb(trx);
      }),
    } as unknown as Database;

    const models = {
      structured: jest.fn().mockResolvedValueOnce({
        value: { safeToShare: true },
        model: 'google.gemma-4-e2b',
        inputTokens: 10,
        outputTokens: 2,
      }),
    } as unknown as Models;

    const repo = new QuestionsRepository(db, undefined, models);
    const res = await repo.publishShared(actor, privateId);

    expect(res).toEqual({ id: sharedId, shared: true });
    expect(models.structured).toHaveBeenCalledTimes(1);
  });

  it('creates an organisation-private copy and regenerates embedding when editing a shared question', async () => {
    const sharedId = '77777777-7777-4777-8777-777777777777';
    const copyId = '88888888-8888-4888-8888-888888888888';

    const insertMock = jest.fn(() => ({
      onConflict: () => ({
        ignore: () => ({ returning: async () => [{ id: copyId }] }),
      }),
    }));
    const db = {
      tenant: jest.fn().mockResolvedValueOnce({
        id: sharedId,
        question: 'What is 2+2?',
        answer: '4',
        explanation: 'Sum',
        options: null,
        question_type: 7,
        difficulty: 'easy',
        grade_level: '1',
        language: 'en',
        visibility: 'shared',
      }),
      write: jest.fn(async (cb) => {
        const trx = jest.fn((table: string) => {
          if (table === 'ai.questions') {
            const semantic = {
              select: () => semantic,
              where: () => semantic,
              modify: () => semantic,
              whereIn: () => semantic,
              whereRaw: () => semantic,
              orderBy: () => semantic,
              limit: async () => [],
            };

            return {
              select: () => semantic,
              where: (cond: Record<string, unknown>) => {
                if ('organisation_id' in cond && 'id' in cond) {
                  return {
                    modify: () => ({
                      forUpdate: () => ({ first: async () => undefined }),
                    }),
                  };
                }
                return { first: async () => ({ id: copyId }) };
              },
              insert: insertMock,
            };
          }
          if (table === 'ai.question_topics') {
            return {
              where: () => ({ select: async () => [{ topic_id: topicId }] }),
              insert: () => ({
                onConflict: () => ({ ignore: async () => undefined }),
              }),
            };
          }
          return {};
        });
        return cb(Object.assign(trx, { raw: jest.fn() }));
      }),
    } as unknown as Database;

    const models = {
      embed: jest.fn().mockResolvedValue({
        vector: Array(512).fill(0.03),
        provider: 'bedrock',
        model: 'test',
        spaceId: 'test-512',
        dimensions: 512,
      }),
    } as unknown as Models;

    const repo = new QuestionsRepository(db, undefined, models);
    jest.spyOn(repo, 'findByHash').mockResolvedValue(undefined);
    jest.spyOn(repo, 'findSemanticCandidates').mockResolvedValue([]);
    const res = await repo.edit(actor, sharedId, { answer: 'Four (4)' }, false);

    expect(res).toEqual({ id: copyId, copied: true });
    expect(models.embed).toHaveBeenCalledWith(
      'embedding',
      'What is 2+2? Four (4)',
    );
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        visibility: 'organisation-private',
        organisation_id: actor.organisationId,
        answer: 'Four (4)',
        content_hash: questionHash('What is 2+2?', 'Four (4)', null),
        embedding: JSON.stringify(Array(512).fill(0.03)),
      }),
    );
  });

  it('returns standardised QuestionDto with topics, sources, correctOptions, and timestamps from reusable()', async () => {
    const qId = '99999999-9999-4999-8999-999999999991';
    const createdAt = new Date('2026-12-01T00:00:00Z');
    const updatedAt = new Date('2026-12-02T00:00:00Z');
    const dbRow = {
      id: qId,
      question: 'Pick prime',
      answer: '2',
      explanation: 'Only even prime',
      options: ['2', '4'],
      question_type: 1,
      language: 'en',
      difficulty: 'easy',
      grade_level: '5',
      verification_status: 1,
      visibility: 'organisation-private',
      created_at: createdAt,
      updated_at: updatedAt,
      metadata: {
        educationallyEligible: true,
        correctOptions: ['2'],
      },
    };

    const db = {
      tenant: jest.fn(async (_org, cb) => {
        const trx = jest.fn((table: string) => {
          if (table === 'ai.questions') {
            const chain = {
              select: () => chain,
              where: () => chain,
              whereRaw: () => chain,
              whereIn: () => chain,
              modify: () => chain,
              orderBy: () => chain,
              limit: async () => [dbRow],
            };
            return chain;
          }
          if (table === 'ai.question_topics as qt') {
            return {
              join: () => ({
                whereIn: () => ({
                  select: async () => [
                    { question_id: qId, id: topicId, name: 'Primes' },
                  ],
                }),
              }),
            };
          }
          if (table === 'ai.question_documents as qd') {
            return {
              join: () => ({
                whereIn: () => ({
                  select: async () => [
                    {
                      question_id: qId,
                      document_id: docId,
                      file_name: 'math.pdf',
                      sources: [{ chunkId, page: 3 }],
                    },
                  ],
                }),
              }),
            };
          }
          return {};
        });
        return cb(Object.assign(trx, { raw: jest.fn() }));
      }),
    } as unknown as Database;

    const repo = new QuestionsRepository(db);
    const res = await repo.reusable(actor.organisationId, {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'easy',
      gradeLevel: '5',
      language: 'en',
      count: 1,
    });

    expect(res).toEqual([
      {
        id: qId,
        question: 'Pick prime',
        answer: '2',
        explanation: 'Only even prime',
        options: ['2', '4'],
        correctOptions: ['2'],
        question_type: 'mcq',
        language: 'en',
        difficulty: 'easy',
        grade_level: '5',
        verification_status: 1,
        visibility: 'organisation-private',
        created_at: createdAt,
        updated_at: updatedAt,
        topics: [{ id: topicId, name: 'Primes' }],
        sources: [
          {
            documentId: docId,
            documentName: 'math.pdf',
            chunkId,
            pageNumber: 3,
          },
        ],
      },
    ]);
  });
});
