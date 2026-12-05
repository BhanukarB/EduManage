import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { BedrockModels } from './models';
import { z } from 'zod';

const mockSend = jest.fn();

jest.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: jest
    .fn()
    .mockImplementation(() => ({ send: mockSend })),
  ConverseCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'Converse', input })),
  ConverseStreamCommand: jest
    .fn()
    .mockImplementation((input) => ({ __cmd: 'ConverseStream', input })),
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

describe('BedrockModels', () => {
  const originalFetch = global.fetch;
  let models: BedrockModels;

  beforeEach(() => {
    jest.clearAllMocks();
    models = new BedrockModels();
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
      { instruction: 'Return JSON', data: 'test' },
      z.strictObject({ ok: z.boolean() }),
    );
    expect(res.value).toEqual({ ok: true });
    expect(res.model).toBe('google.gemma-4-e2b');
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
      { instruction: 'Return JSON', data: 'test' },
      z.strictObject({ ok: z.boolean() }),
    );
    expect(res.value).toEqual({ ok: true });
    expect(res.model).toBe('amazon.nova-lite-v1:0');
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('does not retry permanent 403/400 errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      body: { cancel: jest.fn() },
    });

    await expect(
      models.generate({ instruction: 'hi', data: 'there' }, (t) => t),
    ).rejects.toThrow(BadGatewayException);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('rejects prompts exceeding token budget before calling providers', async () => {
    global.fetch = jest.fn();
    await expect(
      models.generate({ instruction: 'hi', data: 'x'.repeat(20000) }, (t) => t),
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

    const res = await models.embed('photosynthesis');
    expect(res).toHaveLength(512);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('streams chunks from Gemma SSE and falls back to Nova stream on transient failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      body: { cancel: jest.fn() },
    });

    async function* fakeNovaStream() {
      yield { contentBlockDelta: { delta: { text: 'Hello ' } } };
      yield {
        contentBlockDelta: { delta: { text: 'world' } },
        metadata: { usage: { inputTokens: 5, outputTokens: 2 } },
      };
    }
    mockSend.mockResolvedValueOnce({ stream: fakeNovaStream() });

    const chunks: string[] = [];
    for await (const chunk of models.stream({
      instruction: 'hi',
      data: 'there',
    })) {
      chunks.push(chunk);
    }
    expect(chunks.join('')).toBe('Hello world');
  });
});
