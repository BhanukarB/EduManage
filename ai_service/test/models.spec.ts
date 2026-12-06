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
    });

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
    });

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
    global.fetch = jest.fn();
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

  it('classifies Bedrock ValidationException with Operation not allowed as access failure and falls back', async () => {
    const validationAccessError = Object.assign(
      new Error('Operation not allowed'),
      {
        name: 'ValidationException',
        $metadata: { httpStatusCode: 400 },
      },
    );
    const router = new ModelRouter({
      providers: {
        bedrockA: { type: 'runtime', enabled: true, region: 'us-east-1' },
        bedrockB: { type: 'runtime', enabled: true, region: 'ap-southeast-2' },
      },
      models: {
        primary: {
          provider: 'bedrockA',
          id: 'model-a',
          capabilities: ['generation', 'vision'],
          inputLimit: 16000,
          outputLimit: 3000,
          pricing: [1, 2],
          outputTokenParam: 'max_tokens',
          sendDimensions: true,
          structuredOutput: 'none',
        },
        fallback: {
          provider: 'bedrockB',
          id: 'model-b',
          capabilities: ['generation', 'vision'],
          inputLimit: 16000,
          outputLimit: 3000,
          pricing: [1, 2],
          outputTokenParam: 'max_tokens',
          sendDimensions: true,
          structuredOutput: 'none',
        },
        embed: {
          provider: 'bedrockB',
          id: 'amazon.titan-embed-text-v2:0',
          capabilities: ['embedding'],
          inputLimit: 16000,
          outputLimit: 3000,
          pricing: [1, 0],
          spaceId: 'titan-v2-normalized-512',
          dimensions: [512],
          outputTokenParam: 'max_tokens',
          sendDimensions: true,
          structuredOutput: 'none',
        },
      },
      defaultGeneration: ['primary', 'fallback'],
      routes: { embedding: ['embed'] },
    });

    mockSend
      .mockRejectedValueOnce(validationAccessError)
      .mockResolvedValueOnce({
        output: { message: { content: [{ text: 'fallback-ok' }] } },
        stopReason: 'end_turn',
        usage: { inputTokens: 5, outputTokens: 2 },
      });

    const res = await router.generate(
      'chat',
      { instruction: 'hi', data: 'there' },
      (t) => t,
    );
    expect(res.value).toBe('fallback-ok');
    expect(res.model).toBe('bedrockB/model-b');
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('rejects Bedrock guardrail_intervened as safety and falls back on max_tokens truncation', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ finish_reason: 'length', message: { content: 'partial' } }],
        usage: { prompt_tokens: 5, completion_tokens: 10 },
      }),
    });

    mockSend.mockResolvedValueOnce({
      stopReason: 'max_tokens',
      output: { message: { content: [{ text: 'cut' }] } },
      usage: { inputTokens: 5, outputTokens: 10 },
    });

    await expect(
      models.generate('chat', { instruction: 'hi', data: 'there' }, (t) => t),
    ).rejects.toThrow('Inference failed: response');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ finish_reason: 'stop', message: { content: 'ok' } }],
        usage: { prompt_tokens: 5, completion_tokens: 2 },
      }),
    });

    mockSend.mockResolvedValueOnce({
      stopReason: 'guardrail_intervened',
      output: { message: { content: [{ text: '' }] } },
      usage: { inputTokens: 5, outputTokens: 1 },
    });

    // Primary succeeds here; test Bedrock safety directly via fallback
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 403 }));
    await expect(
      models.generate('chat', { instruction: 'hi', data: 'there' }, (t) => t),
    ).rejects.toThrow('safety');
  });
});
