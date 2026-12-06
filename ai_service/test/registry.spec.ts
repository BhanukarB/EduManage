import { ModelRouter } from '../src/modules/providers/model-router';
import {
  loadRegistry,
  validateRegistry,
} from '../src/modules/providers/registry';
import { withJobUsage } from '../src/modules/providers/usage';
import { z } from 'zod';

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
});
