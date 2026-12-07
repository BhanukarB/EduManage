import { validateRegistry } from '../src/modules/providers/registry';
import { ModelRouter } from '../src/modules/providers/model-router';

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
    sign: jest.fn(async (req) => ({ ...req, headers: req.headers })),
  })),
}));

describe('Batch Embedding & ModelRouter.embedBatch', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const buildRegistry = () =>
    validateRegistry(
      {
        providers: {
          deepinfra: {
            type: 'openai',
            endpoint: 'https://api.deepinfra.com/v1/openai',
            credentialEnv: 'DEEPINFRA_KEY',
          },
          bedrock: {
            type: 'runtime',
            region: 'ap-southeast-2',
          },
        },
        models: {
          chat: {
            provider: 'deepinfra',
            id: 'google/gemma-4-26b-a4b-it',
            capabilities: ['generation', 'vision'],
            pricing: [0.1, 0.2],
          },
          diEmbed: {
            provider: 'deepinfra',
            id: 'BAAI/bge-large-en-v1.5',
            capabilities: ['embedding'],
            spaceId: 'shared-512',
            dimensions: [512],
            pricing: [0.01, 0],
          },
          titanEmbed: {
            provider: 'bedrock',
            id: 'amazon.titan-embed-text-v2:0',
            capabilities: ['embedding'],
            spaceId: 'shared-512',
            dimensions: [512],
            pricing: [0.02, 0],
          },
        },
        defaultGeneration: ['chat'],
        routes: { embedding: ['diEmbed', 'titanEmbed'] },
      },
      { env: { DEEPINFRA_KEY: 'test-key' }, requireNonZeroPricing: true },
    );

  it('batches embeddings in a single OpenAI-compatible request and sorts by index', async () => {
    process.env.DEEPINFRA_KEY = 'test-key';
    const router = new ModelRouter(buildRegistry());

    const v0 = Array(512).fill(0.1);
    const v1 = Array(512).fill(0.2);
    const v2 = Array(512).fill(0.3);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { index: 2, embedding: v2 },
          { index: 0, embedding: v0 },
          { index: 1, embedding: v1 },
        ],
        usage: { prompt_tokens: 45 },
      }),
    });

    const result = await router.embedBatch('embedding', [
      'chunk zero',
      'chunk one',
      'chunk two',
    ]);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      (global.fetch as jest.Mock).mock.calls[0][1].body as string,
    );
    expect(body.input).toEqual(['chunk zero', 'chunk one', 'chunk two']);
    expect(result.map((r) => r.vector[0])).toEqual([0.1, 0.2, 0.3]);
    expect(result[0]).toMatchObject({
      provider: 'deepinfra',
      model: 'BAAI/bge-large-en-v1.5',
      spaceId: 'shared-512',
      dimensions: 512,
    });
  });

  it('falls back to non-batch provider with bounded concurrency and preserves accounting', async () => {
    process.env.DEEPINFRA_KEY = 'test-key';
    const settle = jest.fn().mockResolvedValue(undefined);
    const reserve = jest.fn().mockResolvedValue(settle);
    const router = new ModelRouter(buildRegistry(), { reserve });

    // Primary DeepInfra fails with 503 across attempts -> falls back to Bedrock RuntimeAdapter
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response('{}', { status: 503 }));

    let inFlight = 0;
    let maxInFlight = 0;
    mockSend.mockImplementation(async (cmd: { input: { body: string } }) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight--;
      const parsed = JSON.parse(cmd.input.body) as { inputText: string };
      const fill = Number(parsed.inputText.split('-')[1] ?? 0);
      return {
        body: new TextEncoder().encode(
          JSON.stringify({
            embedding: Array(512).fill(fill),
            inputTextTokenCount: 5,
          }),
        ),
      };
    });

    const texts = Array.from({ length: 6 }, (_, i) => `chunk-${i}`);
    const result = await router.embedBatch('embedding', texts);

    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(result).toHaveLength(6);
    expect(result.map((r) => r.vector[0])).toEqual([0, 1, 2, 3, 4, 5]);
    expect(result[0].provider).toBe('bedrock');
    expect(settle).toHaveBeenCalledWith(30, 0);
  });

  it('rejects batch responses with invalid dimensions', async () => {
    process.env.DEEPINFRA_KEY = 'test-key';
    const router = new ModelRouter(buildRegistry());

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { index: 0, embedding: Array(512).fill(0.1) },
          { index: 1, embedding: Array(256).fill(0.2) },
        ],
        usage: { prompt_tokens: 20 },
      }),
    });
    mockSend.mockRejectedValue(new Error('fallback disabled'));

    await expect(
      router.embedBatch('embedding', ['one', 'two']),
    ).rejects.toThrow('Inference failed');
  });
});
