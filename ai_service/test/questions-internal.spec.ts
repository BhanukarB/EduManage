import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { QuestionsInternalController } from '../src/modules/questions/questions-internal.controller';
import type { QuestionsRepository } from '../src/modules/questions/questions.repository';
import { validated, type Actor } from '../src/modules/common/context';
import {
  InternalService,
  persistChunksSchema,
} from '../src/modules/internal/internal.service';
import { InternalApiClient } from '../src/lambda/internal-client';
import { loadRegistry } from '../src/modules/providers/registry';
import type { JobsService } from '../src/modules/jobs/jobs.service';
import type { ProcessingRepository } from '../src/modules/processing/processing.repository';
import type { DailyAccounting } from '../src/modules/providers/accounting';
import type { TopicsService } from '../src/modules/topics/topics.service';

describe('QuestionsInternalController', () => {
  const questionId = '11111111-1111-4111-8111-111111111111';
  const orgId = '22222222-2222-4222-8222-222222222222';

  it('rejects non-internal network requests when x-internal-token is absent', async () => {
    const repo = {
      bulkResolveForAssessment: jest.fn(),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const actor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'teacher',
      permissions: ['ai_read', 'create_assessment'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '203.0.113.5' },
    } as unknown as Request;

    await expect(
      controller.bulkResolve(actor, req, { questionIds: [questionId] }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects actors without assessment creation or review permissions (P1-22)', async () => {
    const repo = {
      bulkResolveForAssessment: jest.fn(),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const studentLikeActor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'student',
      permissions: ['ai_read'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;

    await expect(
      controller.bulkResolve(studentLikeActor, req, {
        questionIds: [questionId],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('resolves verified questions for authorized teacher on loopback', async () => {
    const expected = [
      {
        id: questionId,
        question: 'What is 2+2?',
        questionType: 'mcq',
        options: ['3', '4'],
        answer: '4',
        correctOptions: ['4'],
        explanation: '2+2=4',
        updatedAt: '2026-12-08T10:00:00.000Z',
        verificationStatus: 1,
      },
    ];
    const repo = {
      bulkResolveForAssessment: jest.fn().mockResolvedValue(expected),
    } as unknown as QuestionsRepository;
    const controller = new QuestionsInternalController(repo);
    const actor: Actor = {
      userId: '33333333-3333-4333-8333-333333333333',
      organisationId: orgId,
      branchId: null,
      role: 'teacher',
      permissions: ['ai_read', 'create_assessment'],
    };
    const req = {
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;

    const result = await controller.bulkResolve(actor, req, {
      questionIds: [questionId],
    });
    expect(result).toEqual({ questions: expected });
  });
});

describe('persistChunksSchema and InternalService.persistChunks', () => {
  const jobId = '44444444-4444-4444-8444-444444444444';
  const lease = '55555555-5555-4555-8555-555555555555';
  const docId = '66666666-6666-4666-8666-666666666666';
  const chunkId = '77777777-7777-4777-8777-777777777777';

  function buildChunk(metadata?: Record<string, unknown>) {
    const registry = loadRegistry();
    const model = registry.models[registry.routes.embedding![0]];
    return {
      id: chunkId,
      chunk_index: 0,
      content: 'Chapter 1: Chemical Reactions and Equations.',
      chunk_type: 'image' as const,
      page_number: 1,
      ...(metadata !== undefined ? { metadata } : {}),
      embedding: Array(512).fill(0.01),
      embedding_provider: model.provider,
      embedding_model: model.id,
      embedding_space_id: model.spaceId!,
      embedding_dimensions: 512 as const,
    };
  }

  function createService() {
    const savePageChunksAndCheckpoint = jest.fn().mockResolvedValue(undefined);
    const jobs = {
      findActiveWithLease: jest.fn().mockResolvedValue({
        id: jobId,
        document_id: docId,
        organisation_id: '22222222-2222-4222-8222-222222222222',
      }),
    } as unknown as JobsService;
    const processingRepo = {
      savePageChunksAndCheckpoint,
    } as unknown as ProcessingRepository;
    const service = new InternalService(
      jobs,
      processingRepo,
      {} as DailyAccounting,
      {} as TopicsService,
    );
    return { service, savePageChunksAndCheckpoint };
  }

  it('accepts and persists chapter, section, heading, and imageKey metadata', async () => {
    const metadata = {
      imageKey: `images/${docId}/${'a'.repeat(64)}.png`,
      chapter: 'Chapter 1: Chemical Reactions',
      section: '1.1 Chemical Equations',
      heading: 'Balancing Chemical Equations',
    };
    const parsed = validated(persistChunksSchema, {
      lease,
      page: 1,
      nextChunkIndex: 1,
      totalPages: 10,
      chunks: [buildChunk(metadata)],
    });

    const { service, savePageChunksAndCheckpoint } = createService();
    const result = await service.persistChunks(jobId, parsed);

    expect(result).toEqual({ saved: 1, page: 1, nextChunkIndex: 1 });
    expect(savePageChunksAndCheckpoint).toHaveBeenCalledWith(
      expect.objectContaining({ id: jobId, document_id: docId }),
      lease,
      [expect.objectContaining({ id: chunkId, metadata })],
      1,
      1,
      10,
    );
  });

  it('remains backward compatible when structural metadata is empty or omitted', async () => {
    const withEmpty = validated(persistChunksSchema, {
      lease,
      page: 1,
      nextChunkIndex: 1,
      chunks: [buildChunk({})],
    });
    const withOmitted = validated(persistChunksSchema, {
      lease,
      page: 1,
      nextChunkIndex: 1,
      chunks: [buildChunk(undefined)],
    });

    expect(withEmpty.chunks[0].metadata).toEqual({});
    expect(withOmitted.chunks[0].metadata).toEqual({});

    const { service, savePageChunksAndCheckpoint } = createService();
    await service.persistChunks(jobId, withOmitted);
    expect(savePageChunksAndCheckpoint).toHaveBeenCalledWith(
      expect.anything(),
      lease,
      [expect.objectContaining({ metadata: {} })],
      1,
      1,
      undefined,
    );
  });

  it('rejects unknown metadata keys under strict validation and preserves image provenance checks', async () => {
    expect(() =>
      validated(persistChunksSchema, {
        lease,
        page: 1,
        nextChunkIndex: 1,
        chunks: [buildChunk({ chapter: 'Ch 1', unknownKey: 'disallowed' })],
      }),
    ).toThrow(BadRequestException);

    const wrongDocId = '88888888-8888-4888-8888-888888888888';
    const parsed = validated(persistChunksSchema, {
      lease,
      page: 1,
      nextChunkIndex: 1,
      chunks: [
        buildChunk({ imageKey: `images/${wrongDocId}/${'b'.repeat(64)}.png` }),
      ],
    });
    const { service } = createService();
    await expect(service.persistChunks(jobId, parsed)).rejects.toThrow(
      BadRequestException,
    );
  });
});

describe('InternalApiClient diagnostics', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function makeResponse(body: string, status: number): Response {
    const encoded = Buffer.from(body, 'utf8');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded);
        controller.close();
      },
    });
    return new Response(stream, {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  it('logs path, status, and sanitised validation detail without leaking credentials, content, or embeddings', async () => {
    const token = 's'.repeat(40);
    const client = new InternalApiClient('https://internal.test', token);
    const errorSpy = jest
      .spyOn((client as unknown as { log: { error: jest.Mock } }).log, 'error')
      .mockImplementation(() => undefined);

    const secretContent = 'PRIVATE_DOC_BODY_DO_NOT_LOG';
    const secretEmbedding = [0.1234, -0.5678, 0.9012, -0.3456];
    global.fetch = jest.fn().mockResolvedValue(
      makeResponse(
        JSON.stringify({
          statusCode: 400,
          error: 'Bad Request',
          message: [
            `chunks.0.metadata Unrecognized key: "foo" Bearer ${token} [0.1234,-0.5678,0.9012,-0.3456]`,
          ],
        }),
        400,
      ),
    );

    const path = '/internal/jobs/44444444-4444-4444-8444-444444444444/chunks';
    let caught: unknown;
    try {
      await client.persistChunks(
        '44444444-4444-4444-8444-444444444444',
        '55555555-5555-4555-8555-555555555555',
        1,
        1,
        [
          {
            id: '77777777-7777-4777-8777-777777777777',
            chunk_index: 0,
            content: secretContent,
            chunk_type: 'text',
            page_number: 1,
            metadata: {},
            embedding: JSON.stringify(secretEmbedding),
            embedding_provider: 'deepinfra',
            embedding_model: 'model',
            embedding_space_id: 'space',
            embedding_dimensions: 512,
          },
        ],
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(HttpException);
    const message = (caught as HttpException).message;
    expect(message).toContain('Internal callback failed (400)');
    expect(message).toContain('chunks.0.metadata Unrecognized key');
    expect(message).not.toContain(token);
    expect(message).not.toContain(secretContent);
    expect(message).not.toContain('0.1234');

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(errorSpy.mock.calls[0][0]);
    expect(logged).toContain(path);
    expect(logged).toContain('"status":400');
    expect(logged).toContain('chunks.0.metadata Unrecognized key');
    expect(logged).not.toContain(token);
    expect(logged).not.toContain(secretContent);
    expect(logged).not.toContain('0.1234');
  });

  it('omits raw non-JSON bodies from callback error logs and exceptions', async () => {
    const client = new InternalApiClient(
      'https://internal.test',
      't'.repeat(40),
    );
    const errorSpy = jest
      .spyOn((client as unknown as { log: { error: jest.Mock } }).log, 'error')
      .mockImplementation(() => undefined);

    global.fetch = jest
      .fn()
      .mockResolvedValue(
        makeResponse('<html>RAW_GATEWAY_BODY_DO_NOT_LEAK</html>', 502),
      );

    await expect(
      client.claim('44444444-4444-4444-8444-444444444444'),
    ).rejects.toThrow('Internal callback failed (502)');

    expect(errorSpy).toHaveBeenCalledWith({
      event: 'internal_callback_failed',
      path: '/internal/jobs/44444444-4444-4444-8444-444444444444/claim',
      status: 502,
    });
  });

  it('drops document content, credentials, and embeddings even when echoed inside response error messages', async () => {
    const token = 'tok!' + 'x'.repeat(36);
    const client = new InternalApiClient('https://internal.test', token);
    const errorSpy = jest
      .spyOn((client as unknown as { log: { error: jest.Mock } }).log, 'error')
      .mockImplementation(() => undefined);

    const sensitiveDoc =
      'Photosynthesis converts sunlight into chemical energy';
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature12345';

    // Case 1: 400 with echoed document content, verbatim token, JWT, api_key, and scientific-notation embedding
    global.fetch = jest.fn().mockResolvedValueOnce(
      makeResponse(
        JSON.stringify({
          statusCode: 400,
          error: 'Bad Request',
          message: [
            `chunks.0.content Too big: expected string to have <=1600 characters, received "${sensitiveDoc}"`,
            `chunks.0.metadata Unrecognized key: "badKey" api_key="secretval" ${token} ${jwt}`,
            'chunks.0.embedding.0 Invalid input: expected number, received [0.1234,-5.6e-3,0.9012,-0.3456]',
            sensitiveDoc,
          ],
        }),
        400,
      ),
    );

    let err400: unknown;
    try {
      await client.claim('44444444-4444-4444-8444-444444444444');
    } catch (err) {
      err400 = err;
    }

    const msg400 = (err400 as HttpException).message;
    expect(msg400).toContain('chunks.0.content Too big');
    expect(msg400).toContain('chunks.0.metadata Unrecognized key: "badKey"');
    expect(msg400).toContain('chunks.0.embedding.0 Invalid input');
    expect(msg400).not.toContain('Photosynthesis');
    expect(msg400).not.toContain('secretval');
    expect(msg400).not.toContain(token);
    expect(msg400).not.toContain(jwt);
    expect(msg400).not.toContain('0.1234');
    expect(msg400).not.toContain('-5.6e-3');

    // Case 2: 500 response echoing SQL/document content
    global.fetch = jest.fn().mockResolvedValueOnce(
      makeResponse(
        JSON.stringify({
          statusCode: 500,
          error: 'Internal Server Error',
          message: `SELECT content FROM ai.document_chunks WHERE content = '${sensitiveDoc}'`,
        }),
        500,
      ),
    );

    await expect(
      client.claim('44444444-4444-4444-8444-444444444444'),
    ).rejects.toThrow('Internal callback failed (500): Internal Server Error');

    const serializedLogs = JSON.stringify(errorSpy.mock.calls);
    expect(serializedLogs).not.toContain('Photosynthesis');
    expect(serializedLogs).not.toContain('secretval');
    expect(serializedLogs).not.toContain(token);
    expect(serializedLogs).not.toContain(jwt);
    expect(serializedLogs).not.toContain('0.1234');
    expect(serializedLogs).not.toContain('SELECT content');
  });
});
