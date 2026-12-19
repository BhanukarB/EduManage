import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import knex, { type Knex } from 'knex';
import { QuestionsRepository } from '../src/modules/questions/questions.repository';
import type { Database } from '../src/modules/common/database';
import type { Embedding } from '../src/modules/providers/models';
import type { Generation, Job } from '../src/modules/common/contracts';

function loadRootEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const envPath = resolve(__dirname, '../../.env');
  if (!existsSync(envPath)) return out;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) {
      out[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return out;
}

function unitVec(axis: number, secondary = 0): number[] {
  const v = Array<number>(512).fill(0);
  v[axis % 512] = 1;
  if (secondary !== 0) {
    v[(axis + 1) % 512] = secondary;
    const norm = Math.hypot(v[axis % 512], v[(axis + 1) % 512]);
    v[axis % 512] /= norm;
    v[(axis + 1) % 512] /= norm;
  }
  return v;
}

function makeEmbedding(vector: number[]): Embedding {
  return {
    vector,
    provider: 'bedrock',
    model: 'amazon.titan-embed-text-v2:0',
    spaceId: 'titan-v2-normalized-512',
    dimensions: 512,
  };
}

function sha256(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

describe('PostgreSQL/pgvector retrieval & authorisation integration', () => {
  const env = { ...loadRootEnv(), ...process.env };
  let pg: Knex | undefined;
  let tenantPg: Knex | undefined;
  let dbAdapter: Database;
  let repo: QuestionsRepository;
  let available = false;

  const orgA = randomUUID();
  const orgB = randomUUID();
  const userA = randomUUID();
  const docBig = randomUUID();
  const docSmall = randomUUID();
  const topicId = randomUUID();
  const sharedQId = randomUUID();
  const privateQId = randomUUID();
  const lateTargetChunkId = randomUUID();

  beforeAll(async () => {
    const connection = env.AI_WRITER_DATABASE_URL || {
      host: env.DB_HOST || 'localhost',
      port: Number(env.DB_PORT || 5432),
      user: env.DB_USER || 'postgres',
      password: env.DB_PASSWORD || undefined,
      database: env.DB_NAME || 'class_manage',
    };
    const tenantUrl = env.AI_TENANT_DATABASE_URL;

    pg = knex({
      client: 'pg',
      connection,
      pool: { min: 0, max: 3 },
    });
    tenantPg = tenantUrl
      ? knex({ client: 'pg', connection: tenantUrl, pool: { min: 0, max: 3 } })
      : pg;

    try {
      const check = await pg.raw<{ rows: Array<{ ok: number }> }>(
        'SELECT 1 AS ok',
      );
      available = check.rows[0]?.ok === 1;
    } catch {
      available = false;
      await pg.destroy();
      if (tenantPg !== pg) await tenantPg.destroy();
      pg = undefined;
      return;
    }

    // Wrap real Postgres transactions with RLS org setting (mirrors Database.tenant)
    const activeTenantPg = tenantPg;
    dbAdapter = {
      tenant: <T>(
        org: string,
        work: (trx: Knex.Transaction) => Promise<T>,
      ): Promise<T> =>
        activeTenantPg.transaction(async (trx) => {
          await trx.raw("select set_config('ai.organisation_id', ?, true)", [
            org,
          ]);
          return work(trx);
        }),
      write: <T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
        pg!.transaction(work),
    } as unknown as Database;
    repo = new QuestionsRepository(dbAdapter);

    // Seed isolated synthetic test fixtures
    await pg.transaction(async (trx) => {
      await trx('ai.topics').insert({
        id: topicId,
        name: `IntegrationOptics-${topicId.slice(0, 8)}`,
      });
      await trx('ai.documents').insert([
        {
          id: docBig,
          content_hash: sha256(`big-${docBig}`),
          file_name: 'ncert-big.pdf',
          s3_key: `documents/${docBig}.pdf`,
          mime_type: 'application/pdf',
          file_size: 1000,
          page_count: 60,
          processing_status: 2,
          metadata: { topicIds: [topicId] },
        },
        {
          id: docSmall,
          content_hash: sha256(`small-${docSmall}`),
          file_name: 'handout-small.pdf',
          s3_key: `documents/${docSmall}.pdf`,
          mime_type: 'application/pdf',
          file_size: 200,
          page_count: 2,
          processing_status: 2,
          metadata: { topicIds: [topicId] },
        },
      ]);
      await trx('ai.document_access').insert([
        {
          id: randomUUID(),
          document_id: docBig,
          organisation_id: orgA,
          uploaded_by: userA,
          file_name: 'ncert-big.pdf',
        },
        {
          id: randomUUID(),
          document_id: docSmall,
          organisation_id: orgA,
          uploaded_by: userA,
          file_name: 'handout-small.pdf',
        },
      ]);

      const bigChunks = Array.from({ length: 120 }, (_, i) => {
        const page = Math.floor(i / 2) + 1;
        const isLateOpticsTarget = i === 100;
        const isDiagram = i === 6 || i === 108;
        const isNumerical = i === 10 || i === 104;
        const vec = isLateOpticsTarget
          ? unitVec(7)
          : unitVec((i % 20) + 20, 0.1);
        return {
          id: isLateOpticsTarget ? lateTargetChunkId : randomUUID(),
          document_id: docBig,
          chunk_index: i,
          chunk_type: isDiagram ? 'image' : isNumerical ? 'table' : 'text',
          page_number: page,
          content: isLateOpticsTarget
            ? 'Snell law of refraction states n1 sin(theta1) = n2 sin(theta2) for light rays.'
            : isDiagram
              ? `Figure ${page}.1 labelled circuit diagram on page ${page}.`
              : isNumerical
                ? `Calculate resistance using V = I * R with current 2 A on page ${page}.`
                : `Textbook passage ${i + 1} on page ${page} covering general science concepts.`,
          metadata: isDiagram
            ? { imageKey: `images/${docBig}/fig-${page}.png` }
            : {},
          embedding: JSON.stringify(vec),
          embedding_provider: 'bedrock',
          embedding_model: 'amazon.titan-embed-text-v2:0',
          embedding_space_id: 'titan-v2-normalized-512',
          embedding_dimensions: 512,
        };
      });

      const smallChunks = Array.from({ length: 4 }, (_, i) => ({
        id: randomUUID(),
        document_id: docSmall,
        chunk_index: i,
        chunk_type: 'text',
        page_number: Math.floor(i / 2) + 1,
        content: `Curated teacher handout note ${i + 1} about refraction.`,
        metadata: {},
        embedding: JSON.stringify(unitVec(7, 0.2)),
        embedding_provider: 'bedrock',
        embedding_model: 'amazon.titan-embed-text-v2:0',
        embedding_space_id: 'titan-v2-normalized-512',
        embedding_dimensions: 512,
      }));

      await trx('ai.document_chunks').insert([...bigChunks, ...smallChunks]);

      await trx('ai.questions').insert([
        {
          id: sharedQId,
          question: 'What does Snell law state about refraction of light?',
          answer: 'n1 sin(theta1) = n2 sin(theta2)',
          explanation: 'Law of refraction.',
          question_type: 1,
          difficulty: 'medium',
          grade_level: '10',
          language: 'en',
          options: JSON.stringify([
            'n1 sin(theta1) = n2 sin(theta2)',
            'F = ma',
          ]),
          metadata: {
            educationallyEligible: true,
            correctOptions: ['n1 sin(theta1) = n2 sin(theta2)'],
          },
          content_hash: sha256(`q-shared-${sharedQId}`),
          embedding: JSON.stringify(unitVec(7)),
          embedding_provider: 'bedrock',
          embedding_model: 'amazon.titan-embed-text-v2:0',
          embedding_space_id: 'titan-v2-normalized-512',
          embedding_dimensions: 512,
          origin: 'teacher-created',
          visibility: 'shared',
          organisation_id: null,
          verification_status: 1,
        },
        {
          id: privateQId,
          question: 'Private Org A question about Snell law?',
          answer: 'Secret answer',
          explanation: 'Private.',
          question_type: 1,
          difficulty: 'medium',
          grade_level: '10',
          language: 'en',
          options: JSON.stringify(['Secret answer', 'Other']),
          metadata: {
            educationallyEligible: true,
            correctOptions: ['Secret answer'],
          },
          content_hash: sha256(`q-priv-${privateQId}`),
          embedding: JSON.stringify(unitVec(7)),
          embedding_provider: 'bedrock',
          embedding_model: 'amazon.titan-embed-text-v2:0',
          embedding_space_id: 'titan-v2-normalized-512',
          embedding_dimensions: 512,
          origin: 'teacher-created',
          visibility: 'organisation-private',
          organisation_id: orgA,
          verification_status: 1,
        },
      ]);
    });
  });

  afterAll(async () => {
    if (pg) {
      await pg('ai.generation_jobs')
        .whereIn('organisation_id', [orgA, orgB])
        .del();
      await pg('ai.questions').whereIn('id', [sharedQId, privateQId]).del();
      await pg('ai.documents').whereIn('id', [docBig, docSmall]).del();
      await pg('ai.topics').where('id', topicId).del();
      if (tenantPg && tenantPg !== pg) await tenantPg.destroy();
      await pg.destroy();
    }
  });

  it('executes documentChunks() cleanly for ordinary, diagram-based, and numerical types across the full span', async () => {
    if (!available) return;

    // Ordinary MCQ must include early AND final page (page 60), NOT collapse to page 1..10
    const ordinary = await repo.documentChunks(orgA, [docBig], 20, 'mcq');
    expect(ordinary).toHaveLength(20);
    const pages = ordinary.map((c) => c.page_number);
    expect(Math.min(...pages)).toBe(1);
    expect(Math.max(...pages)).toBe(60);

    // Diagram-based executes jsonb_exists(c.metadata, 'imageKey') with zero column ambiguity
    const diagrams = await repo.documentChunks(
      orgA,
      [docBig],
      20,
      'diagram-based',
    );
    expect(diagrams).toHaveLength(20);
    expect(
      diagrams.some((c) => c.metadata?.imageKey?.includes(`fig-4.png`)),
    ).toBe(true);
    expect(
      diagrams.some((c) => c.metadata?.imageKey?.includes(`fig-55.png`)),
    ).toBe(true);

    // Numerical executes equation/table regex cleanly and covers both early and late pages
    const numerical = await repo.documentChunks(
      orgA,
      [docBig],
      20,
      'numerical',
    );
    expect(numerical).toHaveLength(20);
    expect(numerical.some((c) => c.page_number === 6)).toBe(true);
    expect(numerical.some((c) => c.page_number === 53)).toBe(true);

    // Multi-doc water-filling: small 4-chunk doc gets ALL 4 chunks, big doc gets 16 across full span
    const multi = await repo.documentChunks(
      orgA,
      [docBig, docSmall],
      20,
      'mcq',
    );
    expect(multi).toHaveLength(20);
    expect(multi.filter((c) => c.document_id === docSmall)).toHaveLength(4);
    const bigMultiPages = multi
      .filter((c) => c.document_id === docBig)
      .map((c) => c.page_number);
    expect(Math.max(...bigMultiPages)).toBe(60);
  });

  it('executes chunks(), retrieveTopicChunks(), and findRelevantChunksForQuestion() against real pgvector', async () => {
    if (!available) return;

    const queryVec = makeEmbedding(unitVec(7));
    const hybrid = await repo.chunks(
      orgA,
      [docBig],
      'Snell law refraction',
      queryVec,
      5,
      { maxDistance: 0.62 },
    );
    expect(hybrid[0].id).toBe(lateTargetChunkId);

    // Joined retrieveTopicChunks() executes with qualified c.metadata/c.chunk_type/c.content
    const topicHits = await repo.retrieveTopicChunks(
      orgA,
      [topicId],
      'Snell law refraction',
      queryVec,
      5,
      'diagram-based',
      [docBig],
    );
    expect(topicHits.length).toBeGreaterThan(0);
    expect(topicHits.every((c) => c.document_id === docBig)).toBe(true);

    // Stored-embedding hybrid lookup reuses q.embedding <=> c.embedding directly
    const matched = await repo.findRelevantChunksForQuestion(
      orgA,
      docBig,
      sharedQId,
      'Snell law refraction',
      3,
    );
    expect(matched[0].id).toBe(lateTargetChunkId);

    // Cross-tenant isolation: Org B cannot read Org A's private question embeddings
    const orgBMatch = await repo.findRelevantChunksForQuestion(
      orgB,
      docBig,
      privateQId,
      'Snell law refraction',
      3,
    );
    expect(orgBMatch.some((c) => c.id === lateTargetChunkId)).toBe(false);
  });

  it('populates allowedDocumentIds in enqueue() and rejects unauthorised docs', async () => {
    if (!available) return;

    const actorA = {
      userId: userA,
      organisationId: orgA,
      branchId: null,
      role: 'org_admin',
      permissions: ['ai_read', 'ai_manage'],
    };
    const g: Generation = {
      documentIds: [docSmall],
      topicIds: [topicId],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 2,
      idempotencyKey: `itest-${randomUUID()}`,
    };
    const jobId = await repo.enqueue(actorA, g, []);
    const row = await pg!<Job>('ai.generation_jobs')
      .where('id', jobId)
      .first('configuration');
    expect(row?.configuration.allowedDocumentIds).toEqual([docSmall]);

    // Org B cannot enqueue a job referencing Org A's document
    await expect(
      repo.enqueue(
        { ...actorA, organisationId: orgB },
        { ...g, idempotencyKey: `itest-b-${randomUUID()}` },
        [],
      ),
    ).rejects.toThrow('Requested material unavailable');

    // Revocation check at persistence: saveGeneratedQuestion rejects ungranted doc
    const fakeJob: Job = {
      id: jobId,
      organisation_id: orgB,
      requested_by: userA,
      document_id: docSmall,
      job_type: 'question-generation',
      status: 1,
      idempotency_key: 'k',
      configuration: { generation: g, lease: 'lease-int' },
      retry_count: 0,
    };
    await expect(
      repo.saveGeneratedQuestion(
        fakeJob,
        'lease-int',
        g,
        {
          question: 'Test?',
          answer: 'Yes',
          explanation: '',
          options: ['Yes', 'No'],
          correctOptions: ['Yes'],
        },
        sha256(`save-${randomUUID()}`),
        undefined,
        undefined,
        'mock/model',
        [topicId],
        [
          {
            id: randomUUID(),
            document_id: docSmall,
            page_number: 1,
            content: 'x',
            chunk_type: 'text',
            metadata: {},
          },
        ],
        [],
      ),
    ).rejects.toThrow();
  });
});
