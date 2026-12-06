import { BadRequestException } from '@nestjs/common';
import { ModelRouter } from '../src/modules/providers/model-router';
import { z } from 'zod';

const mockSend = jest.fn();

jest.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: jest
    .fn()
    .mockImplementation(() => ({ send: mockSend })),
  ConverseCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'Converse', input })),
  InvokeModelCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'InvokeModel', input })),
}));

jest.mock('@aws-sdk/credential-provider-node', () => ({
  defaultProvider: jest.fn(() =>
    jest.fn().mockResolvedValue({ accessKeyId: 'k', secretAccessKey: 's' }),
  ),
}));

jest.mock('@smithy/signature-v4', () => ({
  SignatureV4: jest.fn().mockImplementation(() => ({
    sign: jest.fn(async (req) => ({
      ...req,
      headers: { ...req.headers, authorization: 'AWS4-HMAC-SHA256 ...' },
    })),
  })),
}));

describe('ModelRouter', () => {
  const originalFetch = global.fetch;
  let models: ModelRouter;

  beforeEach(() => {
    jest.clearAllMocks();
    models = new ModelRouter();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('uses Gemma 4 E2B primary model and strips markdown fences in structured JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '```json\n{"ok":true}\n```' } }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }),
    }) as unknown as typeof fetch;

    const res = await models.structured(
      'chat',
      { instruction: 'Return JSON', data: 'test' },
      z.strictObject({ ok: z.boolean() }),
    );
    expect(res.value).toEqual({ ok: true });
    expect(res.model).toBe('mantle/google.gemma-4-e2b');
    expect(res.inputTokens).toBe(12);
    expect(res.outputTokens).toBe(4);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('falls back to Nova Lite when Gemma returns invalid JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'not json at all' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
    }) as unknown as typeof fetch;

    mockSend.mockResolvedValueOnce({
      output: { message: { content: [{ text: '{"ok":true}' }] } },
      usage: { inputTokens: 20, outputTokens: 6 },
    });

    const res = await models.structured(
      'chat',
      { instruction: 'Return JSON', data: 'test' },
      z.strictObject({ ok: z.boolean() }),
    );
    expect(res.value).toEqual({ ok: true });
    expect(res.model).toBe('bedrock/amazon.nova-lite-v1:0');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('falls back on provider access denial and stops on invalid input or a safety refusal', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 403 }))
      .mockResolvedValueOnce(new Response('{}', { status: 400 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'content_policy_violation' } }),
          { status: 400 },
        ),
      );
    mockSend.mockResolvedValueOnce({
      output: { message: { content: [{ text: 'ok' }] } },
      usage: { inputTokens: 2, outputTokens: 1 },
    });
    const call = () =>
      models.generate('chat', { instruction: 'hi', data: 'there' }, (t) => t);
    expect((await call()).value).toBe('ok');
    await expect(call()).rejects.toThrow(BadRequestException);
    await expect(call()).rejects.toThrow('safety');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
  it('rejects prompts exceeding conservative token budget before calling providers', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    await expect(
      models.generate(
        'chat',
        { instruction: 'hi', data: 'x'.repeat(60000) },
        (t) => t,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('generates 512-dimensional embeddings via Titan Text Embeddings V2', async () => {
    const embedding = Array.from({ length: 512 }, (_, i) => i * 0.001);
    mockSend.mockResolvedValueOnce({
      body: new TextEncoder().encode(
        JSON.stringify({ embedding, inputTextTokenCount: 7 }),
      ),
    });

    const res = await models.embed('embedding', 'photosynthesis');
    expect(res.vector).toHaveLength(512);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
});
