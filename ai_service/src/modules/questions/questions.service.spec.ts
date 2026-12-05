import { QuestionsService } from './questions.service';
import { QuestionsRepository, questionHash } from './questions.repository';
import {
  questionTypeToCode,
  formatQuestionRow,
  type Generation,
  type Job,
  type Question,
} from '../common/contracts';
import type { Actor } from '../common/context';
import type { Database } from '../common/database';
import type { Models } from '../providers/models';
import type { Storage } from '../documents/storage';
import type { Duplicates } from './duplicates';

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
      materials: jest.fn().mockResolvedValue(['Algebra']),
      reusable: jest.fn().mockResolvedValue(existing),
      enqueue: jest.fn(),
    } as unknown as QuestionsRepository;

    const service = new QuestionsService(
      {} as Duplicates,
      repo,
      {} as Database,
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

  it('generates only missing questions (e.g. 35 reused out of 50 -> generates 15) and validates document sources', async () => {
    const reused = Array.from({ length: 35 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    })) as Question[];

    const g: Generation = {
      documentIds: [docId],
      topicIds: [topicId],
      questionType: 'short-answer',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 37,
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

    const repo = {
      materials: jest.fn().mockResolvedValue(['Physics']),
      reusable: jest.fn().mockResolvedValue(reused),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 1,
          content: 'Force equals mass times acceleration.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
    } as unknown as QuestionsRepository;

    const models = {
      embed: jest.fn().mockResolvedValue(Array(512).fill(0.02)),
      structured: jest
        .fn()
        // Batch of 2 questions
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 100,
          outputTokens: 50,
          value: {
            questions: [
              {
                question: 'What is Newton second law?',
                answer: 'F = ma',
                explanation: 'Force = mass * acceleration',
                options: [],
                correctOptions: [],
                chunkIds: [chunkId],
                topicIds: [topicId],
              },
              {
                question: 'Define acceleration?',
                answer: 'Rate of change of velocity',
                explanation: 'dv/dt',
                options: [],
                correctOptions: [],
                chunkIds: [chunkId],
                topicIds: [topicId],
              },
            ],
          },
        })
        // Grounding check 1
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 20,
          outputTokens: 5,
          value: { supported: true },
        })
        // Grounding check 2
        .mockResolvedValueOnce({
          model: 'google.gemma-4-e2b',
          inputTokens: 20,
          outputTokens: 5,
          value: { supported: true },
        }),
    } as unknown as Models;

    const duplicates = {
      equivalent: jest.fn().mockResolvedValue(undefined),
    } as unknown as Duplicates;

    let seq = 100;
    const db = {
      write: jest.fn(async (cb) => {
        const qId = `10000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
        const trx = jest.fn((table: string) => {
          if (table === 'ai.generation_jobs') {
            return {
              where: () => ({
                whereRaw: () => ({
                  forUpdate: () => ({ first: async () => ({ id: job.id }) }),
                }),
              }),
            };
          }
          if (table === 'ai.document_access') {
            return {
              where: () => ({
                whereIn: () => ({
                  forShare: () => ({ select: async () => [{ id: 'grant-1' }] }),
                }),
              }),
            };
          }
          if (table === 'ai.questions') {
            return {
              insert: () => ({
                onConflict: () => ({ ignore: async () => undefined }),
              }),
              modify: () => ({
                forShare: () => ({
                  first: async () => ({
                    id: qId,
                    verification_status: 0,
                    organisation_id: actor.organisationId,
                  }),
                }),
              }),
            };
          }
          return {
            insert: () => ({
              onConflict: () => ({ ignore: async () => undefined }),
            }),
          };
        });
        return cb(trx);
      }),
    } as unknown as Database;

    const service = new QuestionsService(
      duplicates,
      repo,
      db,
      models,
      {} as Storage,
    );
    const result = await service.generate(job, 'lease-1');

    expect((result.questionIds as string[]).length).toBe(37);
    expect(models.structured).toHaveBeenCalledTimes(3); // 1 batch generation + 2 grounding checks
  });

  it('creates an organisation-private copy when editing a shared question instead of modifying it globally', async () => {
    const sharedId = '77777777-7777-4777-8777-777777777777';
    const copyId = '88888888-8888-4888-8888-888888888888';

    const insertMock = jest.fn(() => ({
      onConflict: () => ({ ignore: async () => undefined }),
    }));
    const db = {
      write: jest.fn(async (cb) => {
        const trx = jest.fn((table: string) => {
          if (table === 'ai.questions') {
            return {
              where: (cond: Record<string, unknown>) => {
                if ('organisation_id' in cond && 'id' in cond) {
                  return {
                    modify: () => ({
                      forUpdate: () => ({ first: async () => undefined }),
                    }),
                  };
                }
                if ('visibility' in cond) {
                  return {
                    first: async () => ({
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
        return cb(trx);
      }),
    } as unknown as Database;

    const repo = new QuestionsRepository(db);
    const res = await repo.edit(actor, sharedId, { answer: 'Four (4)' }, false);

    expect(res).toEqual({ id: copyId, copied: true });
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        visibility: 'organisation-private',
        organisation_id: actor.organisationId,
        answer: 'Four (4)',
        content_hash: questionHash('What is 2+2?', 'Four (4)', null),
      }),
    );
  });
});
