import { ChatService } from './chat.service';
import type { QuestionsRepository } from '../questions/questions.repository';
import type { Database } from '../common/database';
import type { Models } from '../providers/models';
import type { Storage } from '../documents/storage';
import type { Actor } from '../common/context';

describe('ChatService (Student RAG)', () => {
  const student: Actor = {
    userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    organisationId: '11111111-1111-4111-8111-111111111111',
    branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    role: 'student',
    permissions: ['ai_read', 'ai_chat'],
  };
  const docId = '22222222-2222-4222-8222-222222222222';
  const chunkId = '44444444-4444-4444-8444-444444444444';

  it('reuses verified question-document answer without calling LLM', async () => {
    const repo = {
      materials: jest.fn().mockResolvedValue([]),
    } as unknown as QuestionsRepository;
    const db = {
      tenant: jest.fn(async (_org, cb) => {
        const trx = (table: string) => {
          if (table === 'ai.questions as q') {
            return {
              join: () => ({
                where: () => ({
                  whereIn: () => ({
                    whereRaw: () => ({
                      select: () => ({
                        first: async () => ({
                          answer:
                            'Photosynthesis converts light energy into chemical energy.',
                          sources: [{ chunkId }],
                          document_id: docId,
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          return {
            where: () => ({
              whereIn: () => ({
                select: async () => [
                  {
                    id: chunkId,
                    document_id: docId,
                    page_number: 3,
                    metadata: {},
                  },
                ],
              }),
            }),
          };
        };
        return cb(trx);
      }),
    } as unknown as Database;

    const models = {
      embed: jest.fn(),
      structured: jest.fn(),
    } as unknown as Models;
    const service = new ChatService(repo, db, models, {} as Storage);

    const res = await service.answer(student, {
      documentIds: [docId],
      question: 'What is photosynthesis?',
    });

    expect(res).toEqual({
      answer: 'Photosynthesis converts light energy into chemical energy.',
      citations: [{ documentId: docId, page: 3, chunkId }],
      reused: true,
      grounded: true,
    });
    expect(models.embed).not.toHaveBeenCalled();
    expect(models.structured).not.toHaveBeenCalled();
  });

  it('returns insufficient evidence when no chunks match', async () => {
    const repo = {
      materials: jest.fn().mockResolvedValue([]),
      chunks: jest.fn().mockResolvedValue([]),
    } as unknown as QuestionsRepository;
    const db = {
      tenant: jest.fn(async (_org, cb) =>
        cb(() => ({
          join: () => ({
            where: () => ({
              whereIn: () => ({
                whereRaw: () => ({
                  select: () => ({ first: async () => undefined }),
                }),
              }),
            }),
          }),
        })),
      ),
    } as unknown as Database;
    const models = {
      embed: jest.fn().mockResolvedValue(Array(512).fill(0.01)),
      structured: jest.fn(),
    } as unknown as Models;

    const service = new ChatService(repo, db, models, {} as Storage);
    const res = await service.answer(student, {
      documentIds: [docId],
      question: 'Unrelated?',
    });

    expect(res.grounded).toBe(false);
    expect(res.reused).toBe(false);
    expect(models.structured).not.toHaveBeenCalled();
  });

  it('streams grounded answer deltas and final citations', async () => {
    const repo = {
      materials: jest.fn().mockResolvedValue([]),
      chunks: jest.fn().mockResolvedValue([
        {
          id: chunkId,
          document_id: docId,
          page_number: 2,
          content: 'Water boils at 100 degrees Celsius.',
          chunk_type: 'text',
          metadata: {},
        },
      ]),
    } as unknown as QuestionsRepository;
    const db = {
      tenant: jest.fn(async (_org, cb) =>
        cb(() => ({
          join: () => ({
            where: () => ({
              whereIn: () => ({
                whereRaw: () => ({
                  select: () => ({ first: async () => undefined }),
                }),
              }),
            }),
          }),
        })),
      ),
    } as unknown as Database;

    async function* fakeStream() {
      yield 'Water boils ';
      yield 'at 100°C.';
    }
    const models = {
      embed: jest.fn().mockResolvedValue(Array(512).fill(0.01)),
      stream: jest.fn().mockReturnValue(fakeStream()),
      structured: jest.fn().mockResolvedValue({
        value: { supported: true, citedChunkIds: [chunkId] },
        model: 'google.gemma-4-e2b',
        inputTokens: 10,
        outputTokens: 5,
      }),
    } as unknown as Models;

    const service = new ChatService(repo, db, models, {} as Storage);
    const events = [];
    for await (const ev of service.answerStream(student, {
      documentIds: [docId],
      question: 'At what temperature does water boil?',
    })) {
      events.push(ev);
    }

    expect(events).toEqual([
      { type: 'delta', text: 'Water boils ' },
      { type: 'delta', text: 'at 100°C.' },
      {
        type: 'done',
        data: {
          answer: 'Water boils at 100°C.',
          citations: [{ documentId: docId, page: 2, chunkId }],
          reused: false,
          grounded: true,
        },
      },
    ]);
  });
});
