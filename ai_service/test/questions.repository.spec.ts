import { QuestionsRepository } from '../src/modules/questions/questions.repository';

describe('QuestionsRepository batch persistence (AI-01)', () => {
  it('groups source chunks by document_id and performs one bulk insert into ai.question_documents', async () => {
    const questionDocInserts: Array<Record<string, unknown>[]> = [];

    const makeBuilder = (table: string) => {
      const builder: Record<string, jest.Mock> = {
        innerJoin: jest.fn(() => builder),
        where: jest.fn(() => builder),
        orWhere: jest.fn(() => builder),
        whereIn: jest.fn(() => builder),
        whereRaw: jest.fn(() => builder),
        modify: jest.fn((fn: (q: unknown) => void) => {
          fn(builder);
          return builder;
        }),
        select: jest.fn(() => builder),
        first: jest.fn(async () => {
          if (table === 'ai.generation_jobs') {
            return { id: 'job-1', lease_id: 'lease-1', result: {} };
          }
          if (table === 'ai.questions') {
            return {
              id: 'q-1',
              organisation_id: 'org-1',
              verification_status: 1,
              metadata: { educationallyEligible: true },
            };
          }
          return undefined;
        }),
        forUpdate: jest.fn(() => builder),
        forShare: jest.fn(() => builder),
        limit: jest.fn(() => builder),
        insert: jest.fn(
          (rows: Record<string, unknown> | Record<string, unknown>[]) => {
            if (table === 'ai.question_documents') {
              questionDocInserts.push(Array.isArray(rows) ? rows : [rows]);
            }
            return builder;
          },
        ),
        onConflict: jest.fn(() => builder),
        ignore: jest.fn(async () => []),
        returning: jest.fn(async () => [
          {
            id: 'q-1',
            organisation_id: 'org-1',
            verification_status: 1,
            metadata: { educationallyEligible: true },
          },
        ]),
        update: jest.fn(async () => 1),
        then: jest.fn((resolve: (v: unknown) => unknown) => {
          if (
            table === 'ai.document_access' ||
            table === 'ai.document_access as a'
          ) {
            return Promise.resolve([
              { document_id: 'doc-1' },
              { document_id: 'doc-2' },
            ]).then(resolve);
          }
          return Promise.resolve([]).then(resolve);
        }),
      };
      return builder;
    };

    const trx = Object.assign((table: string) => makeBuilder(table), {
      raw: jest.fn(async () => ({ rows: [] })),
      fn: { now: jest.fn(() => 'NOW()') },
    });

    const db = {
      write: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(trx)),
      read: jest.fn(),
    };

    const repo = new QuestionsRepository(db as never);
    const savedId = await repo.saveGeneratedQuestion(
      {
        id: 'job-1',
        organisation_id: 'org-1',
        status: 1,
        job_type: 'question_generation',
        document_id: 'doc-1',
        attempts: 0,
        max_attempts: 3,
        payload: {},
        result: {},
      } as never,
      'lease-1',
      {
        documentIds: ['doc-1', 'doc-2'],
        topicIds: [],
        questionType: 'mcq',
        difficulty: 'medium',
        count: 5,
      } as never,
      {
        question: 'What is 2+2?',
        answer: '4',
        explanation: 'Basic addition',
        options: ['3', '4', '5', '6'],
        correctOptions: ['4'],
      },
      'hash-1',
      undefined,
      undefined,
      'model-1',
      [],
      [
        { id: 'c-1', document_id: 'doc-1', page_number: 1 } as never,
        { id: 'c-2', document_id: 'doc-1', page_number: 2 } as never,
        { id: 'c-3', document_id: 'doc-2', page_number: 5 } as never,
      ],
      [],
    );

    expect(savedId).toBe('q-1');
    expect(questionDocInserts).toHaveLength(1);
    expect(questionDocInserts[0]).toEqual([
      {
        question_id: 'q-1',
        document_id: 'doc-1',
        sources: JSON.stringify([
          { chunkId: 'c-1', page: 1 },
          { chunkId: 'c-2', page: 2 },
        ]),
        verification_status: 1,
      },
      {
        question_id: 'q-1',
        document_id: 'doc-2',
        sources: JSON.stringify([{ chunkId: 'c-3', page: 5 }]),
        verification_status: 1,
      },
    ]);
  });

  it('updates educational eligibility in a single parameterized batch update per validation batch', async () => {
    const rawCalls: Array<{ sql: string; bindings: unknown[] }> = [];
    const t1 = new Date('2026-12-08T10:00:00.000Z');
    const t2 = new Date('2026-12-08T10:01:00.000Z');

    const trx = {
      raw: jest.fn(async (sql: string, bindings: unknown[]) => {
        rawCalls.push({ sql, bindings });
        return {
          rows: [
            { id: '11111111-1111-4111-8111-111111111111', safe: true },
            { id: '22222222-2222-4222-8222-222222222222', safe: false },
          ],
        };
      }),
    };

    const db = {
      write: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(trx)),
      read: jest.fn(),
    };

    const models = {
      structured: jest.fn(async () => ({
        value: { eligibleIds: ['11111111-1111-4111-8111-111111111111'] },
      })),
    };

    const repo = new QuestionsRepository(
      db as never,
      undefined,
      models as never,
    );
    const eligible = await (
      repo as unknown as {
        educationallyEligible: (
          org: string,
          rows: unknown[],
        ) => Promise<Array<{ id: string }>>;
      }
    ).educationallyEligible('org-1', [
      {
        id: '11111111-1111-4111-8111-111111111111',
        question: 'Q1',
        answer: 'A1',
        explanation: 'E1',
        options: ['A1'],
        grade_level: '10',
        verification_status: 1,
        updated_at: t1,
        metadata: {},
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        question: 'Q2',
        answer: 'A2',
        explanation: 'E2',
        options: ['A2'],
        grade_level: '10',
        verification_status: 0,
        updated_at: t2,
        metadata: {},
      },
    ]);

    expect(db.write).toHaveBeenCalledTimes(1);
    expect(rawCalls).toHaveLength(1);
    expect(rawCalls[0].sql).toContain(
      'unnest(?::uuid[], ?::int[], ?::timestamptz[], ?::boolean[])',
    );
    expect(rawCalls[0].sql).toContain(
      "q.organisation_id = ? OR q.visibility = 'shared'",
    );
    expect(rawCalls[0].sql).toContain(
      "date_trunc('milliseconds', q.updated_at) = v.updated_at",
    );
    expect(rawCalls[0].bindings).toEqual([
      [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ],
      [1, 0],
      [t1, t2],
      [true, false],
      'org-1',
    ]);
    expect(eligible.map((r) => r.id)).toEqual([
      '11111111-1111-4111-8111-111111111111',
    ]);
  });
});
