import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { resolvePoolConfig } from './connector/knex';
import knexConnection from './connector/knex';
import {
  isDatabaseConnectionExhaustedError,
  rethrowIfDatabaseUnavailable,
} from './database-errors';
import { RbacService } from '../modules/rbac/rbac.service';
import type { RbacRepository } from '../modules/rbac/rbac.repository';
import { OrganisationsService } from '../modules/organisations/organisations.service';
import type { OrganisationsRepository } from '../modules/organisations/organisations.repository';
import type { StorageService } from '../modules/storage/storage.service';

describe('Knex pool & singleton configuration', () => {
  it('defaults DB_POOL_MIN to 0 and DB_POOL_MAX to 5', () => {
    const config = resolvePoolConfig({});
    assert.equal(config.min, 0);
    assert.equal(config.max, 5);
    assert.equal(config.idleTimeoutMillis, 30000);
  });

  it('parses valid DB_POOL_MIN and DB_POOL_MAX and clamps min to max', () => {
    assert.deepEqual(resolvePoolConfig({ DB_POOL_MIN: '2', DB_POOL_MAX: '12' }), {
      min: 2,
      max: 12,
      idleTimeoutMillis: 30000,
    });
    assert.deepEqual(resolvePoolConfig({ DB_POOL_MIN: '8', DB_POOL_MAX: '3' }), {
      min: 3,
      max: 3,
      idleTimeoutMillis: 30000,
    });
    assert.deepEqual(resolvePoolConfig({ DB_POOL_MIN: '-1', DB_POOL_MAX: '0' }), {
      min: 0,
      max: 5,
      idleTimeoutMillis: 30000,
    });
  });

  it('reuses a single Knex instance via globalThis', async () => {
    const mod = await import('./connector/knex');
    assert.equal(mod.default, knexConnection);
  });
});

describe('Database connection exhaustion handling', () => {
  it('detects PostgreSQL 53300 and KnexTimeoutError', () => {
    assert.equal(isDatabaseConnectionExhaustedError({ code: '53300', message: 'sorry, too many clients already' }), true);
    assert.equal(isDatabaseConnectionExhaustedError({ name: 'KnexTimeoutError', message: 'Timeout acquiring a connection' }), true);
    assert.equal(isDatabaseConnectionExhaustedError(new Error('Validation failed')), false);
  });

  it('throws ServiceUnavailableException instead of BadRequestException in RbacService', async () => {
    const mockRepo = {
      createRole: async () => {
        const err = new Error('sorry, too many clients already') as Error & { code: string };
        err.code = '53300';
        throw err;
      },
    } as unknown as RbacRepository;

    const service = new RbacService(mockRepo);
    await assert.rejects(
      () => service.createRole({ name: 'tester' } as never),
      (err: unknown) => err instanceof ServiceUnavailableException,
    );
  });

  it('rethrows ServiceUnavailableException on wrapped cause', () => {
    const inner = Object.assign(new Error('Pool is probably full'), { name: 'KnexTimeoutError' });
    const outer = Object.assign(new Error('Query failed'), { cause: inner });
    assert.throws(() => rethrowIfDatabaseUnavailable(outer), ServiceUnavailableException);
  });
});

describe('processStudyMaterialAi error preservation & diagnostic logging', () => {
  function createService(logCalls: Array<{ message: string; error?: unknown; meta?: Record<string, unknown> }>) {
    const mockRepo = {
      findStudyMaterialForAiProcessing: async () => ({
        id: 'mat-1',
        materialUrl: 'organisations/org-1/study/sample.pdf',
        topic: 'Algebra',
      }),
      setStudyMaterialAiDocumentId: async () => undefined,
    } as unknown as OrganisationsRepository;

    const mockStorage = {
      getStoredObject: async () => ({
        body: Readable.from(Buffer.from('%PDF-1.4 secret-doc-content')),
        contentType: 'application/pdf',
      }),
    } as unknown as StorageService;

    const mockRbac = {} as unknown as RbacService;
    const service = new OrganisationsService(mockRepo, mockRbac, mockStorage);
    (service as unknown as { logger: { error: (m: string, e?: unknown, meta?: Record<string, unknown>) => void } }).logger = {
      error: (message: string, error?: unknown, meta?: Record<string, unknown>) => {
        logCalls.push({ message, error, meta });
      },
    };
    return service;
  }

  it('retries the linked document without transferring the study material again', async (t) => {
    const repo = {
      findStudyMaterialForAiProcessing: async () => ({ aiDocumentId: 'doc-1' }),
    } as unknown as OrganisationsRepository;
    const service = new OrganisationsService(repo, {} as RbacService, {} as StorageService);
    const request = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
      assert.equal(url.pathname, '/ai/jobs/ingestion/doc-1/retry');
      assert.equal(init.method, 'POST');
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer test');
      return Response.json({ jobId: 'job-1' });
    });
    const result = await service.processStudyMaterialAi('org-1', 'branch-1', 'class-1', 'mat-1', 'user-1', {
      authorization: 'Bearer test',
    });
    assert.deepEqual(result, { aiDocumentId: 'doc-1', processingStatus: 0, jobId: 'job-1' });
    assert.equal(request.mock.callCount(), 1);
  });

  it('preserves string[] upstream validation messages and logs structured diagnostics without secrets', async () => {
    const logCalls: Array<{ message: string; error?: unknown; meta?: Record<string, unknown> }> = [];
    const service = createService(logCalls);
    const originalFetch = globalThis.fetch;

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ statusCode: 400, message: ['size must not exceed 10MB', 'mimeType unsupported'] }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    try {
      await assert.rejects(
        () =>
          service.processStudyMaterialAi('org-1', 'branch-1', 'class-1', 'mat-1', 'user-1', {
            authorization: 'Bearer super-secret-token',
          }),
        (err: unknown) =>
          err instanceof BadRequestException &&
          err.message === 'size must not exceed 10MB; mimeType unsupported',
      );

      assert.equal(logCalls.length, 1);
      const logged = logCalls[0];
      assert.equal(logged.meta?.upstreamStatus, 400);
      assert.equal(logged.meta?.validationError, 'size must not exceed 10MB; mimeType unsupported');
      assert.equal(logged.meta?.fileSize, Buffer.from('%PDF-1.4 secret-doc-content').length);
      assert.equal(logged.meta?.mimeType, 'application/pdf');
      const serialized = JSON.stringify(logged);
      assert.equal(serialized.includes('super-secret-token'), false);
      assert.equal(serialized.includes('secret-doc-content'), false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('preserves string upstream error messages on complete-ingest', async () => {
    const logCalls: Array<{ message: string; error?: unknown; meta?: Record<string, unknown> }> = [];
    const service = createService(logCalls);
    const originalFetch = globalThis.fetch;
    let callCount = 0;

    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({ uploadId: 'up-1', url: 'https://storage.example/put', headers: { 'x-amz-meta-secret': 'sig' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (callCount === 2) {
        return new Response(null, { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'AI quota exceeded for this organisation' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      await assert.rejects(
        () =>
          service.processStudyMaterialAi('org-1', 'branch-1', 'class-1', 'mat-1', 'user-1', {
            authorization: 'Bearer super-secret-token',
          }),
        (err: unknown) =>
          err instanceof ForbiddenException &&
          err.message === 'AI quota exceeded for this organisation',
      );

      assert.equal(logCalls.length, 1);
      assert.equal(logCalls[0].meta?.stage, 'complete-ingest');
      assert.equal(logCalls[0].meta?.upstreamStatus, 403);
      assert.equal(logCalls[0].meta?.validationError, 'AI quota exceeded for this organisation');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('streams study material upload with incremental SHA-256 when contentLength is known (BE-01)', async () => {
    const payload = Buffer.from('%PDF-1.4 streamed-content');
    const expectedHash = (await import('crypto')).createHash('sha256').update(payload).digest('hex');
    const { Readable } = await import('stream');
    const repo = {
      findStudyMaterialForAiProcessing: async () => ({
        id: 'mat-stream',
        materialUrl: 'study-materials/org-1/branch-1/class-1/stream.pdf',
        topic: 'Streamed Notes',
      }),
      setStudyMaterialAiDocumentId: async () => undefined,
    };
    const storageService = {
      getStoredObject: async () => ({
        body: Readable.from([payload.subarray(0, 8), payload.subarray(8)]),
        contentType: 'application/pdf',
        contentLength: payload.length,
      }),
    };
    const service = new OrganisationsService(repo as never, {} as never, storageService as never);
    let readBufferCalled = false;
    (service as unknown as { readStreamToBuffer: () => Promise<Buffer> }).readStreamToBuffer = async () => {
      readBufferCalled = true;
      return Buffer.alloc(0);
    };

    const originalFetch = globalThis.fetch;
    let completeBody: Record<string, unknown> | null = null;
    let callCount = 0;
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({ uploadId: 'up-stream', url: 'https://storage.example/put', headers: {} }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (callCount === 2) {
        if (init?.body && typeof (init.body as ReadableStream).getReader === 'function') {
          const reader = (init.body as ReadableStream).getReader();
          while (!(await reader.read()).done) {
            // drain stream
          }
        }
        return new Response(null, { status: 200 });
      }
      completeBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ documentId: 'doc-stream', jobId: 'job-stream', processingStatus: 0 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const result = await service.processStudyMaterialAi('org-1', 'branch-1', 'class-1', 'mat-stream', 'user-1', {});
      assert.equal(readBufferCalled, false);
      assert.equal(completeBody?.['sha256'], expectedHash);
      assert.equal(result.aiDocumentId, 'doc-stream');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
