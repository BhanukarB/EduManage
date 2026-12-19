import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ModelRouter } from '../src/modules/providers/model-router';
import {
  loadRegistry,
  validateRegistry,
} from '../src/modules/providers/registry';
import { withJobUsage } from '../src/modules/providers/usage';
import { z } from 'zod';
import { runDocumentIngestion } from '../src/modules/processing/ingestion-pipeline';
import * as extractor from '../src/modules/processing/document-extractor';
import type { Document, Job } from '../src/modules/common/contracts';
import {
  assertReembedPrivacy,
  estimateReembedCost,
  parseReembedArgs,
} from '../src/scripts/reembed';

const external = {
  providers: {
    external: { type: 'openai', endpoint: 'https://inference.example/v1' },
    offline: { type: 'runtime', enabled: false, region: 'test' },
  },
  models: {
    offline: {
      provider: 'offline',
      id: 'offline',
      capabilities: ['generation', 'vision'],
      pricing: [0, 0],
    },
    text: {
      provider: 'external',
      id: 'text',
      capabilities: ['generation'],
      pricing: [1, 2],
    },
    image: {
      provider: 'external',
      id: 'image',
      capabilities: ['generation', 'vision'],
      pricing: [1, 2],
    },
    embed: {
      provider: 'external',
      id: 'vector',
      capabilities: ['embedding'],
      pricing: [1, 0],
      dimensions: [512],
      spaceId: 'space-A',
    },
  },
  defaultGeneration: ['offline', 'text', 'image'],
  routes: { grounding: ['image'], embedding: ['embed'] },
};
const prompt = { instruction: 'answer', data: 'document' };
const success = () =>
  Response.json({
    choices: [{ message: { content: '{"ok":true}' } }],
    usage: { prompt_tokens: 8, completion_tokens: 3 },
  });
describe('configured inference', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });
  it('switches to an external endpoint and routes tasks and images to capable enabled models', async () => {
    const prev = process.env.AI_MODEL_REGISTRY;
    let router: ModelRouter;
    try {
      process.env.AI_MODEL_REGISTRY = JSON.stringify(external);
      router = new ModelRouter(loadRegistry());
    } finally {
      if (prev === undefined) delete process.env.AI_MODEL_REGISTRY;
      else process.env.AI_MODEL_REGISTRY = prev;
    }
    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(() => Promise.resolve(success()));
    global.fetch = fetchMock;
    const schema = z.object({ ok: z.boolean() });
    expect((await router.structured('chat', prompt, schema)).model).toBe(
      'external/text',
    );
    expect((await router.structured('grounding', prompt, schema)).model).toBe(
      'external/image',
    );
    expect(
      (
        await router.structured(
          'chat',
          { ...prompt, images: [new Uint8Array([1])] },
          schema,
        )
      ).model,
    ).toBe('external/image');
    expect(
      fetchMock.mock.calls.every(
        ([url]) =>
          url instanceof URL &&
          url.href === 'https://inference.example/v1/chat/completions',
      ),
    ).toBe(true);
    expect(fetchMock.mock.calls[2][1]?.body).toEqual(
      expect.stringContaining('data:image/png;base64,AQ=='),
    );
  });
  it('checks embedding fallback compatibility and selected dimensions at startup', () => {
    for (const changes of [{ spaceId: 'space-B' }, { dimensions: [1024] }]) {
      expect(() =>
        validateRegistry({
          ...external,
          models: {
            ...external.models,
            other: { ...external.models.embed, ...changes },
          },
          routes: { embedding: ['embed', 'other'] },
        }),
      ).toThrow(/embedding/);
    }
  });
  it('returns external embedding provenance and rejects malformed dimensions', async () => {
    const response = (length: number) =>
      Response.json({
        data: [{ embedding: Array<number>(length).fill(0.1) }],
        usage: { prompt_tokens: 3 },
      });
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(response(512))
      .mockResolvedValueOnce(response(256));
    const router = new ModelRouter(validateRegistry(external));
    expect(await router.embed('embedding', 'test')).toMatchObject({
      provider: 'external',
      model: 'vector',
      spaceId: 'space-A',
      dimensions: 512,
    });
    await expect(router.embed('embedding', 'test')).rejects.toThrow();
  });
  it('checks cumulative budgets before billing a retry and accounts for failed validation attempts', async () => {
    global.fetch = jest
      .fn()
      .mockImplementation(() => Promise.resolve(success()));
    const router = new ModelRouter(validateRegistry(external));
    const schema = z.object({ other: z.boolean() });
    const exhausted = await withJobUsage(
      () => router.structured('chat', prompt, schema).then((r) => r.value),
      99999,
    );
    expect(exhausted.error).toMatchObject({ status: 429 });
    expect(global.fetch).not.toHaveBeenCalled();
    const invalid = await withJobUsage(() =>
      router.structured('chat', prompt, schema).then((r) => r.value),
    );
    expect(invalid).toMatchObject({
      result: null,
      inputTokens: 16,
      outputTokens: 6,
      models: ['external/text', 'external/image'],
    });
  });
  it('opens the circuit after repeated access failures and probes again after cooldown', async () => {
    const router = new ModelRouter(
      validateRegistry({
        ...external,
        routes: { ...external.routes, chat: ['text'] },
      }),
    );
    const fetchMock = jest
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response('{}', { status: 403 })),
      );
    global.fetch = fetchMock;
    const call = () => router.generate('chat', prompt, (s) => s);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      for (let i = 0; i < 3; i++)
        await expect(call()).rejects.toThrow('access');
      await expect(call()).rejects.toThrow('unavailable');
      expect(fetchMock).toHaveBeenCalledTimes(3);
      clock.mockReturnValue(now + 31000);
      fetchMock.mockResolvedValueOnce(success());
      expect((await call()).model).toBe('external/text');
    } finally {
      clock.mockRestore();
    }
  });

  it('enforces configured prices against cost already spent by an earlier job attempt', async () => {
    const router = new ModelRouter(validateRegistry(external));
    global.fetch = jest.fn();
    const result = await withJobUsage(
      () => router.generate('chat', prompt, (s) => s).then(() => ({})),
      0,
      1,
    );
    expect(result.error).toMatchObject({ status: 429 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('does not invoke disabled providers', async () => {
    global.fetch = jest.fn();
    const registry = validateRegistry(external);
    registry.providers.external.enabled = false;
    await expect(
      new ModelRouter(registry).generate('chat', prompt, (s) => s),
    ).rejects.toThrow('No enabled model');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('validates vision for transcription, secure endpoints, credentials, enabled routes, and non-zero pricing', () => {
    expect(() =>
      validateRegistry({
        ...external,
        routes: { ...external.routes, transcription: ['text'] },
      }),
    ).toThrow(/vision/i);

    expect(() =>
      validateRegistry({
        ...external,
        defaultGeneration: ['text'],
      }),
    ).toThrow(/transcription/i);

    expect(() =>
      validateRegistry({
        ...external,
        providers: {
          ...external.providers,
          external: {
            type: 'openai',
            endpoint: 'http://inference.example/v1',
          },
        },
      }),
    ).toThrow(/Insecure/);

    expect(() =>
      validateRegistry(
        {
          ...external,
          providers: {
            ...external.providers,
            external: {
              ...external.providers.external,
              credentialEnv: 'MISSING_TEST_KEY',
            },
          },
        },
        { env: {} },
      ),
    ).toThrow(/MISSING_TEST_KEY/);

    expect(() =>
      validateRegistry({
        ...external,
        providers: {
          ...external.providers,
          external: { ...external.providers.external, enabled: false },
        },
      }),
    ).toThrow(/No enabled compatible model/);

    expect(() =>
      validateRegistry(
        {
          ...external,
          models: {
            ...external.models,
            text: { ...external.models.text, pricing: [0, 0] },
          },
        },
        { requireNonZeroPricing: true },
      ),
    ).toThrow(/Zero-cost/);
  });

  it('supports model-specific OpenAI parameters, native-dimension embeddings, and safety/usage errors', async () => {
    const customRegistry = validateRegistry({
      ...external,
      models: {
        ...external.models,
        text: {
          ...external.models.text,
          outputTokenParam: 'max_completion_tokens',
          structuredOutput: 'json_object',
        },
        embed: {
          ...external.models.embed,
          sendDimensions: false,
        },
      },
    });
    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce(
        Response.json({
          data: [{ embedding: Array<number>(512).fill(0.2) }],
          usage: { prompt_tokens: 4 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: [{ embedding: Array<number>(768).fill(0.2) }],
          usage: { prompt_tokens: 4 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            { finish_reason: 'content_filter', message: { content: '' } },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 0 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            { finish_reason: 'stop', message: { content: 'no-usage' } },
          ],
        }),
      );
    global.fetch = fetchMock;

    const router = new ModelRouter(customRegistry);
    await router.structured('chat', prompt, z.object({ ok: z.boolean() }));
    const chatBody = JSON.parse(
      fetchMock.mock.calls[0][1]?.body as string,
    ) as Record<string, unknown>;
    expect(chatBody.max_completion_tokens).toBe(3000);
    expect(chatBody.max_tokens).toBeUndefined();
    expect(chatBody.response_format).toEqual({ type: 'json_object' });

    const emb = await router.embed('embedding', 'hello');
    expect(emb.dimensions).toBe(512);
    const embedBody = JSON.parse(
      fetchMock.mock.calls[1][1]?.body as string,
    ) as Record<string, unknown>;
    expect(embedBody.dimensions).toBeUndefined();

    await expect(router.embed('embedding', 'hello')).rejects.toThrow(
      /Inference failed/,
    );
    await expect(router.generate('chat', prompt, (s) => s)).rejects.toThrow(
      'safety',
    );
    await expect(
      new ModelRouter(
        validateRegistry({
          ...external,
          routes: { ...external.routes, chat: ['text'] },
        }),
      ).generate('chat', prompt, (s) => s),
    ).rejects.toThrow('Inference failed: response');
  });

  it('enforces maintenance cost limits and re-embedding privacy safeguards', async () => {
    const router = new ModelRouter(validateRegistry(external));
    global.fetch = jest.fn();
    const overBudget = await withJobUsage(
      () => router.embed('embedding', 'hello').then(() => ({})),
      0,
      0.5,
      50000,
      0.5,
    );
    expect(overBudget.error).toMatchObject({ status: 429 });
    expect(global.fetch).not.toHaveBeenCalled();

    const parsed = parseReembedArgs([
      'document_chunks',
      'space-A',
      '25',
      '--org',
      '00000000-0000-4000-8000-000000000001',
      '--dry-run',
      '--allow-external',
      '--max-tokens',
      '1000',
      '--max-cost-usd',
      '0.1',
    ]);
    expect(parsed).toMatchObject({
      table: 'document_chunks',
      space: 'space-A',
      limit: 25,
      dryRun: true,
      allowExternal: true,
      maxTokens: 1000,
      maxCostUsd: 0.1,
    });

    expect(() =>
      assertReembedPrivacy({
        table: 'document_chunks',
        isExternalProvider: true,
        allowExternal: false,
      }),
    ).toThrow(/--allow-external/);

    expect(() =>
      assertReembedPrivacy({
        table: 'document_chunks',
        isExternalProvider: true,
        allowExternal: true,
      }),
    ).toThrow(/--org/);

    expect(() =>
      assertReembedPrivacy({
        table: 'topics',
        org: '00000000-0000-4000-8000-000000000001',
        isExternalProvider: false,
        allowExternal: false,
      }),
    ).toThrow(/shared taxonomy/);

    const est = estimateReembedCost(['hello world'], 10);
    expect(est.estimatedTokens).toBeGreaterThan(0);
    expect(est.estimatedUsd).toBeGreaterThan(0);
  });

  it('recovers from invalid transcription kind enum using configured AI_MODEL_REGISTRY fallback over real HTTP', async () => {
    const requestedModels: string[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          model?: string;
          input?: string[];
        };
        res.setHeader('content-type', 'application/json');
        if (req.url === '/v1/embeddings') {
          res.end(
            JSON.stringify({
              data: [{ index: 0, embedding: Array<number>(512).fill(0.01) }],
              usage: { prompt_tokens: 10 },
            }),
          );
          return;
        }
        requestedModels.push(String(body.model));
        if (body.model === 'google/gemma-3-12b-it') {
          res.end(
            JSON.stringify({
              choices: [
                {
                  finish_reason: 'stop',
                  message: {
                    content: JSON.stringify({
                      description: 'Ohm law circuit showing V = IR',
                      kind: 'diagram',
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 40, completion_tokens: 15 },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    description: 'Ohm law circuit showing V = IR',
                    kind: 'image',
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 45, completion_tokens: 18 },
          }),
        );
      });
    });

    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const port = (server.address() as AddressInfo).port;
    const prevRegistry = process.env.AI_MODEL_REGISTRY;
    jest.spyOn(extractor, 'createExtractionPlan').mockResolvedValue({
      totalPages: 1,
      getPage: async (pageNumber) => ({
        pageNumber,
        nativeText: 'Chapter 12 Electricity',
        defaultChunkType: 'text',
        needsVisualTranscription: true,
        renderPng: async () => Buffer.from('fake-png-bytes'),
      }),
    });

    try {
      const realFetch = global.fetch;
      global.fetch = (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ) => {
        const raw =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const rewritten = raw
          .replace('https://primary.example', `http://127.0.0.1:${port}`)
          .replace('https://fallback.example', `http://127.0.0.1:${port}`);
        return realFetch(rewritten, init);
      };
      process.env.AI_MODEL_REGISTRY = JSON.stringify({
        providers: {
          primary: { type: 'openai', endpoint: 'https://primary.example/v1' },
          fallback: { type: 'openai', endpoint: 'https://fallback.example/v1' },
        },
        models: {
          gemma: {
            provider: 'primary',
            id: 'google/gemma-3-12b-it',
            capabilities: ['generation', 'vision'],
            pricing: [0.05, 0.1],
            structuredOutput: 'json_schema',
          },
          nova: {
            provider: 'fallback',
            id: 'amazon.nova-lite-v1:0',
            capabilities: ['generation', 'vision'],
            pricing: [0.06, 0.24],
            structuredOutput: 'json_schema',
          },
          embed: {
            provider: 'primary',
            id: 'embed-model-512',
            capabilities: ['embedding'],
            dimensions: [512],
            spaceId: 'test-512',
            pricing: [0.02, 0],
          },
        },
        defaultGeneration: ['gemma'],
        routes: {
          transcription: ['gemma', 'nova'],
          embedding: ['embed'],
        },
      });

      const router = new ModelRouter(loadRegistry());
      const warnSpy = jest
        .spyOn((router as unknown as { log: { warn: jest.Mock } }).log, 'warn')
        .mockImplementation(() => undefined);

      const savedRows: Array<{
        content: string;
        chunk_type: string;
        metadata: Record<string, unknown>;
      }> = [];
      const doc = {
        id: '22222222-2222-4222-8222-222222222222',
        s3_key: 'documents/electricity.pdf',
        mime_type: 'application/pdf',
        file_name: 'electricity.pdf',
        processing_status: 1,
        page_count: null,
        metadata: {},
      } as Document;
      const job = {
        id: '99999999-9999-4999-8999-999999999999',
        organisation_id: '11111111-1111-4111-8111-111111111111',
        document_id: doc.id,
        job_type: 'document-ingestion',
        status: 1,
        configuration: {},
      } as Job;

      const outcome = await runDocumentIngestion({
        job,
        doc,
        storage: {
          downloadToFile: jest.fn().mockResolvedValue(undefined),
          putImmutable: jest.fn().mockResolvedValue(undefined),
        },
        models: router,
        sink: {
          savePageChunksAndCheckpoint: async (_page, _next, rows) => {
            savedRows.push(...rows);
          },
          identifyTopics: async () => [],
        },
      });

      expect(outcome.status).toBe('completed');
      expect(requestedModels).toEqual([
        'google/gemma-3-12b-it',
        'amazon.nova-lite-v1:0',
      ]);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'model_router_diagnostic',
          task: 'transcription',
          provider: 'primary',
          model: 'google/gemma-3-12b-it',
          responseValidationFailure: 'schema_validation_error',
          willRetry: true,
        }),
      );
      expect(savedRows).toHaveLength(1);
      expect(savedRows[0].chunk_type).toBe('image');
      expect(savedRows[0].content).toContain('Ohm law circuit showing V = IR');
      expect(savedRows[0].metadata).toMatchObject({
        chapter: 'Chapter 12 Electricity',
      });
    } finally {
      if (prevRegistry === undefined) delete process.env.AI_MODEL_REGISTRY;
      else process.env.AI_MODEL_REGISTRY = prevRegistry;
      jest.restoreAllMocks();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
