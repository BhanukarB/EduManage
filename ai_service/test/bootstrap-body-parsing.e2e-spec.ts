import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureAiApp } from '../src/bootstrap';
import { config } from '../src/modules/common/config';
import type { Actor } from '../src/modules/common/context';
import { Database } from '../src/modules/common/database';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { Storage } from '../src/modules/documents/storage';
import { InternalService } from '../src/modules/internal/internal.service';
import { QueuePublisher } from '../src/modules/jobs/queue';
import { Models } from '../src/modules/providers/models';
import { QuestionsRepository } from '../src/modules/questions/questions.repository';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { ChatService } from '../src/modules/rag/chat.service';

describe('AI Service Bootstrap & JSON Body Parsing (HTTP Integration)', () => {
  let app: NestExpressApplication;
  let server: Server;

  const prevInternalToken = config.AI_INTERNAL_TOKEN;
  const prevTrustedProxy = process.env.AI_TRUSTED_PROXY_CIDRS;

  const actor: Actor = {
    userId: randomUUID(),
    organisationId: randomUUID(),
    branchId: null,
    role: 'teacher',
    permissions: ['ai_read', 'ai_manage', 'ai_verify', 'ai_chat'],
  };

  const authHeaders = {
    authorization: 'Bearer test-jwt-token',
  };
  const internalToken = 'test-internal-secret-token-123456';

  const documentsService = {
    begin: jest.fn(
      async (
        _actor: Actor,
        size: number,
        mimeType: string,
        ingest = false,
      ) => ({
        uploadId: randomUUID(),
        url: 'https://s3.example.test/upload',
        fields: {},
        size,
        mimeType,
        ingest,
      }),
    ),
    finish: jest.fn(
      async (
        _actor: Actor,
        body: { uploadId: string; fileName: string; sha256: string },
        ingest = false,
      ) => ({
        id: body.uploadId,
        fileName: body.fileName,
        ingest,
      }),
    ),
  };

  const questionsService = {
    request: jest.fn(async (_actor: Actor, body: Record<string, unknown>) => ({
      jobId: randomUUID(),
      count: body.count,
    })),
  };

  const questionsRepo = {
    edit: jest.fn(
      async (
        _actor: Actor,
        id: string,
        patch: Record<string, unknown>,
        verify: boolean,
        status?: 1 | 2,
      ) => ({
        id,
        patch,
        verify,
        status: status ?? 1,
      }),
    ),
  };

  const chatService = {
    answer: jest.fn(
      async (
        _actor: Actor,
        body: { documentIds: string[]; question: string },
      ) => ({
        answer: `Answer for: ${body.question}`,
        citations: [],
        reused: false,
        grounded: true,
      }),
    ),
  };

  const internalService = {
    persistChunks: jest.fn(
      async (id: string, body: { chunks: unknown[]; page: number }) => ({
        jobId: id,
        page: body.page,
        persisted: body.chunks.length,
      }),
    ),
  };

  let currentActor: Actor = actor;

  beforeAll(async () => {
    config.AI_INTERNAL_TOKEN = internalToken;
    process.env.AI_TRUSTED_PROXY_CIDRS = 'loopback';

    jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () => Response.json(currentActor));

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(Database)
      .useValue({
        onModuleInit: jest.fn().mockResolvedValue(undefined),
        onModuleDestroy: jest.fn().mockResolvedValue(undefined),
        tenant: jest.fn(),
        write: jest.fn(),
      })
      .overrideProvider(Storage)
      .useValue({})
      .overrideProvider(QueuePublisher)
      .useValue({ publish: jest.fn() })
      .overrideProvider(Models)
      .useValue({})
      .overrideProvider(DocumentsService)
      .useValue(documentsService)
      .overrideProvider(QuestionsService)
      .useValue(questionsService)
      .overrideProvider(QuestionsRepository)
      .useValue(questionsRepo)
      .overrideProvider(ChatService)
      .useValue(chatService)
      .overrideProvider(InternalService)
      .useValue(internalService)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>(undefined, {
      bodyParser: false,
    });
    configureAiApp(app);
    await app.init();
    server = app.getHttpServer();
  });

  afterEach(() => {
    currentActor = actor;
    jest.clearAllMocks();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    config.AI_INTERNAL_TOKEN = prevInternalToken;
    if (prevTrustedProxy === undefined) {
      delete process.env.AI_TRUSTED_PROXY_CIDRS;
    } else {
      process.env.AI_TRUSTED_PROXY_CIDRS = prevTrustedProxy;
    }
    await app.close();
  });

  it('preserves trusted proxy configuration from AI_TRUSTED_PROXY_CIDRS', () => {
    const expressApp = app.getHttpAdapter().getInstance() as {
      get: (setting: string) => unknown;
    };
    expect(expressApp.get('trust proxy')).toEqual(['loopback']);
  });

  it('parses JSON body on POST /ai/documents/ingest-url and /ai/documents/complete-ingest', async () => {
    const ingestUrlRes = await request(server)
      .post('/ai/documents/ingest-url')
      .set(authHeaders)
      .send({ size: 2048, mimeType: 'application/pdf' })
      .expect(201);

    expect(ingestUrlRes.body).toMatchObject({
      size: 2048,
      mimeType: 'application/pdf',
      ingest: true,
    });
    expect(documentsService.begin).toHaveBeenCalledWith(
      actor,
      2048,
      'application/pdf',
      true,
    );

    const uploadId = randomUUID();
    const sha256 = 'a'.repeat(64);
    const completeRes = await request(server)
      .post('/ai/documents/complete-ingest')
      .set(authHeaders)
      .send({ uploadId, fileName: 'syllabus.pdf', sha256 })
      .expect(201);

    expect(completeRes.body).toMatchObject({
      id: uploadId,
      fileName: 'syllabus.pdf',
      ingest: true,
    });
    expect(documentsService.finish).toHaveBeenCalledWith(
      actor,
      { uploadId, fileName: 'syllabus.pdf', sha256 },
      true,
    );
  });

  it('parses JSON body on POST /ai/questions/generate', async () => {
    const docId = randomUUID();
    const payload = {
      documentIds: [docId],
      topicIds: [],
      questionType: 'mcq',
      difficulty: 'medium',
      gradeLevel: '10',
      language: 'en',
      count: 5,
    };

    const res = await request(server)
      .post('/ai/questions/generate')
      .set(authHeaders)
      .send(payload)
      .expect(202);

    expect(res.body).toMatchObject({ count: 5 });
    expect(questionsService.request).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({
        documentIds: [docId],
        questionType: 'mcq',
        difficulty: 'medium',
        gradeLevel: '10',
        language: 'en',
        count: 5,
      }),
    );
  });

  it('parses JSON body on PATCH /ai/questions/:id (question editing)', async () => {
    const questionId = randomUUID();
    const res = await request(server)
      .patch(`/ai/questions/${questionId}`)
      .set(authHeaders)
      .send({ question: 'Updated question stem?', difficulty: 'hard' })
      .expect(200);

    expect(res.body).toMatchObject({
      id: questionId,
      patch: { question: 'Updated question stem?', difficulty: 'hard' },
      verify: false,
    });
    expect(questionsRepo.edit).toHaveBeenCalledWith(
      actor,
      questionId,
      { question: 'Updated question stem?', difficulty: 'hard' },
      false,
    );
  });

  it('parses JSON body on POST /ai/questions/:id/verify (verification)', async () => {
    const questionId = randomUUID();
    const res = await request(server)
      .post(`/ai/questions/${questionId}/verify`)
      .set(authHeaders)
      .send({ status: 2 })
      .expect(201);

    expect(res.body).toMatchObject({
      id: questionId,
      verify: true,
      status: 2,
    });
    expect(questionsRepo.edit).toHaveBeenCalledWith(
      actor,
      questionId,
      {},
      true,
      2,
    );
  });

  it('parses JSON body on POST /ai/chat', async () => {
    const docId = randomUUID();
    const res = await request(server)
      .post('/ai/chat')
      .set(authHeaders)
      .send({ documentIds: [docId], question: 'Summarize chapter 1' })
      .expect(201);

    expect(res.body).toMatchObject({
      answer: 'Answer for: Summarize chapter 1',
      grounded: true,
    });
    expect(chatService.answer).toHaveBeenCalledWith(actor, {
      documentIds: [docId],
      question: 'Summarize chapter 1',
    });
  });

  it('enforces conservative 100kb limit on ordinary AI endpoints while retaining 2mb limit on /internal/jobs', async () => {
    const oversizedAiPayload = {
      documentIds: [randomUUID()],
      question: 'x'.repeat(150 * 1024),
    };
    await request(server)
      .post('/ai/chat')
      .set(authHeaders)
      .send(oversizedAiPayload)
      .expect(413);

    const jobId = randomUUID();
    const lease = randomUUID();
    const chunkEmbedding = Array<number>(512).fill(0.125);
    const largeChunks = Array.from({ length: 60 }, (_, idx) => ({
      id: randomUUID(),
      chunk_index: idx,
      content: 'Chunk content '.repeat(50),
      chunk_type: 'text' as const,
      page_number: 1,
      metadata: {},
      embedding: chunkEmbedding,
      embedding_provider: 'bedrock',
      embedding_model: 'amazon.titan-embed-text-v2:0',
      embedding_space_id: 'default',
      embedding_dimensions: 512 as const,
    }));
    const mediumInternalPayload = {
      lease,
      page: 1,
      nextChunkIndex: 60,
      chunks: largeChunks,
    };
    expect(
      Buffer.byteLength(JSON.stringify(mediumInternalPayload)),
    ).toBeGreaterThan(150 * 1024);

    const internalRes = await request(server)
      .post(`/internal/jobs/${jobId}/chunks`)
      .set('x-internal-token', internalToken)
      .send(mediumInternalPayload)
      .expect(201);

    expect(internalRes.body).toMatchObject({
      jobId,
      page: 1,
      persisted: 60,
    });
    expect(internalService.persistChunks).toHaveBeenCalledTimes(1);

    await request(server)
      .post(`/internal/jobs/${jobId}/chunks`)
      .set('x-internal-token', internalToken)
      .set('content-type', 'application/json')
      .send(JSON.stringify({ lease, padding: 'a'.repeat(2_200_000) }))
      .expect(413);
  });

  it('preserves authentication, RBAC, and AiErrors exception handling', async () => {
    await request(server)
      .post('/ai/documents/ingest-url')
      .send({ size: 1024, mimeType: 'application/pdf' })
      .expect(401);

    currentActor = { ...actor, permissions: ['ai_read'] };
    await request(server)
      .post('/ai/documents/ingest-url')
      .set(authHeaders)
      .send({ size: 1024, mimeType: 'application/pdf' })
      .expect(403);

    currentActor = actor;
    const validationRes = await request(server)
      .post('/ai/documents/ingest-url')
      .set(authHeaders)
      .send({ size: -1 })
      .expect(400);
    expect(validationRes.body).toMatchObject({
      statusCode: 400,
    });

    documentsService.begin.mockRejectedValueOnce(
      new Error('Simulated internal DB failure with secret bindings'),
    );
    const errorRes = await request(server)
      .post('/ai/documents/ingest-url')
      .set(authHeaders)
      .send({ size: 1024, mimeType: 'application/pdf' })
      .expect(500);
    expect(errorRes.body).toEqual({
      statusCode: 500,
      message: 'AI request failed',
    });
  });
});
