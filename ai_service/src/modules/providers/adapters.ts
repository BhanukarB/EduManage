import {
  BedrockRuntimeClient,
  ConverseCommand,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import { Sha256 } from '@aws-crypto/sha256-js';
import { z } from 'zod';
import { config } from '../common/config';
import { SYSTEM_PROMPT, type Prompt } from './models';
import type { Model, Provider } from './registry';

export interface Metered<T> {
  value: T;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
}
export interface Adapter {
  generate(m: Model, p: Prompt, signal: AbortSignal): Promise<Metered<string>>;
  embed(
    m: Model,
    text: string,
    signal: AbortSignal,
  ): Promise<Metered<number[]>>;
  embedBatch?(
    m: Model,
    texts: string[],
    signal: AbortSignal,
  ): Promise<Metered<number[][]>>;
}
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly safety = false,
    readonly usage?: { inputTokens: number; outputTokens: number },
    readonly reason?: string,
    readonly finishReason?: string,
  ) {
    super(reason ?? 'Inference request rejected');
  }
}
const count = z.number().int().nonnegative();
const vector = z.array(z.number().finite());
export class RuntimeAdapter implements Adapter {
  private readonly client: BedrockRuntimeClient;
  constructor(p: Provider) {
    this.client = new BedrockRuntimeClient({
      region: p.region,
      endpoint: p.endpoint,
      maxAttempts: 1,
      credentials: defaultProvider({
        profile: p.credentialEnv ? process.env[p.credentialEnv] : undefined,
      }),
    });
  }
  async generate(
    m: Model,
    p: Prompt,
    signal: AbortSignal,
  ): Promise<Metered<string>> {
    const res = await this.client.send(
      new ConverseCommand({
        modelId: m.id,
        system: [{ text: SYSTEM_PROMPT + ' ' + p.instruction }],
        messages: [
          {
            role: 'user',
            content: [
              { text: p.data },
              ...(p.images ?? []).map((bytes) => ({
                image: { format: 'png' as const, source: { bytes } },
              })),
            ],
          },
        ],
        inferenceConfig: {
          maxTokens: m.outputLimit,
          temperature: config.AI_TEMPERATURE,
        },
        ...(p.responseFormat === 'json' &&
        m.structuredOutput === 'json_schema' &&
        p.jsonSchema
          ? {
              outputConfig: {
                textFormat: {
                  type: 'json_schema' as const,
                  structure: {
                    jsonSchema: {
                      name: p.jsonSchema.name,
                      schema: JSON.stringify(p.jsonSchema.schema),
                    },
                  },
                },
              },
            }
          : {}),
      }),
      { abortSignal: signal },
    );
    const usage =
      res.usage?.inputTokens !== undefined &&
      res.usage.outputTokens !== undefined
        ? {
            inputTokens: count.parse(res.usage.inputTokens),
            outputTokens: count.parse(res.usage.outputTokens),
          }
        : undefined;
    if (
      ['guardrail_intervened', 'content_filtered'].includes(
        res.stopReason ?? '',
      )
    )
      throw new ProviderError(422, true, usage, 'safety', res.stopReason);
    if (res.stopReason === 'max_tokens')
      throw new ProviderError(502, false, usage, 'truncated', res.stopReason);
    if (res.stopReason === 'model_context_window_exceeded')
      throw new ProviderError(
        413,
        false,
        usage,
        'context_exceeded',
        res.stopReason,
      );
    if (
      res.stopReason &&
      !['end_turn', 'stop_sequence', 'tool_use'].includes(res.stopReason)
    )
      throw new ProviderError(
        502,
        false,
        usage,
        'unexpected_finish_reason',
        res.stopReason,
      );
    if (!usage)
      throw new ProviderError(
        502,
        false,
        undefined,
        'missing_usage',
        res.stopReason,
      );
    return {
      value:
        res.output?.message?.content?.map((c) => c.text ?? '').join('') ?? '',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      finishReason: res.stopReason,
    };
  }
  async embed(
    m: Model,
    text: string,
    signal: AbortSignal,
  ): Promise<Metered<number[]>> {
    const res = await this.client.send(
      new InvokeModelCommand({
        modelId: m.id,
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify({
          inputText: text,
          dimensions: config.AI_EMBED_DIMENSIONS,
          normalize: true,
        }),
      }),
      { abortSignal: signal },
    );
    const body = z
      .object({
        embedding: vector,
        inputTextTokenCount: count.optional(),
      })
      .parse(JSON.parse(new TextDecoder().decode(res.body)));
    if (body.inputTextTokenCount === undefined)
      throw new ProviderError(502, false, undefined, 'missing_usage');
    if (body.embedding.length !== config.AI_EMBED_DIMENSIONS)
      throw new ProviderError(
        502,
        false,
        { inputTokens: body.inputTextTokenCount, outputTokens: 0 },
        'unsupported_dimensions',
      );
    return {
      value: body.embedding,
      inputTokens: body.inputTextTokenCount,
      outputTokens: 0,
    };
  }
}
export class OpenAIAdapter implements Adapter {
  constructor(
    protected readonly provider: Provider,
    private readonly baseUrl = provider.endpoint!,
  ) {}
  protected headers(request: {
    url: URL;
    body: string;
    headers: Record<string, string>;
  }): Record<string, string> | Promise<Record<string, string>> {
    const key =
      this.provider.credentialEnv && process.env[this.provider.credentialEnv];
    return {
      ...request.headers,
      ...(key ? { authorization: 'Bearer ' + key } : {}),
    };
  }
  private async request(
    path: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    const url = new URL(this.baseUrl.replace(/\/$/, '') + path);
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body) > 3_500_000) throw new ProviderError(413);
    const res = await fetch(url, {
      method: 'POST',
      body,
      headers: await this.headers({
        url,
        body,
        headers: { 'content-type': 'application/json' },
      }),
      redirect: 'error',
      signal,
    });
    if (!res.ok) {
      const error = z
        .object({ error: z.object({ code: z.string() }) })
        .safeParse(await res.json().catch(() => null));
      throw new ProviderError(
        res.status,
        error.success &&
          ['content_filter', 'content_policy_violation'].includes(
            error.data.error.code,
          ),
      );
    }
    return res.json();
  }
  async generate(
    m: Model,
    p: Prompt,
    signal: AbortSignal,
  ): Promise<Metered<string>> {
    const raw = await this.request(
      '/chat/completions',
      {
        model: m.id,
        [m.outputTokenParam ?? 'max_tokens']: m.outputLimit,
        temperature: config.AI_TEMPERATURE,
        ...(p.responseFormat === 'json'
          ? m.structuredOutput === 'json_schema' && p.jsonSchema
            ? {
                response_format: {
                  type: 'json_schema',
                  json_schema: {
                    name: p.jsonSchema.name,
                    strict: p.jsonSchema.strict ?? true,
                    schema: p.jsonSchema.schema,
                  },
                },
              }
            : m.structuredOutput === 'json_object' ||
                m.structuredOutput === 'json_schema'
              ? { response_format: { type: 'json_object' } }
              : {}
          : {}),
        messages: [
          { role: 'system', content: SYSTEM_PROMPT + ' ' + p.instruction },
          {
            role: 'user',
            content: p.images?.length
              ? [
                  { type: 'text', text: p.data },
                  ...p.images.map((img) => ({
                    type: 'image_url',
                    image_url: {
                      url:
                        'data:image/png;base64,' +
                        Buffer.from(img).toString('base64'),
                    },
                  })),
                ]
              : p.data,
          },
        ],
      },
      signal,
    );
    const result = z
      .object({
        choices: z
          .array(
            z.object({
              finish_reason: z.string().nullish(),
              message: z.object({
                refusal: z.string().nullish(),
                content: z.string().nullish(),
              }),
            }),
          )
          .min(1),
        usage: z
          .object({ prompt_tokens: count, completion_tokens: count })
          .optional(),
      })
      .parse(raw);
    const choice = result.choices[0];
    const usage = result.usage
      ? {
          inputTokens: result.usage.prompt_tokens,
          outputTokens: result.usage.completion_tokens,
        }
      : undefined;
    const finishReason = choice.finish_reason ?? undefined;
    if (choice.message.refusal || choice.finish_reason === 'content_filter')
      throw new ProviderError(422, true, usage, 'safety', finishReason);
    if (choice.finish_reason === 'length')
      throw new ProviderError(502, false, usage, 'truncated', finishReason);
    if (
      choice.finish_reason &&
      !['stop', 'tool_calls', 'function_call'].includes(choice.finish_reason)
    )
      throw new ProviderError(
        502,
        false,
        usage,
        'unexpected_finish_reason',
        finishReason,
      );
    if (!usage)
      throw new ProviderError(
        502,
        false,
        undefined,
        'missing_usage',
        finishReason,
      );
    return {
      value: z.string().min(1).parse(choice.message.content),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      finishReason,
    };
  }
  async embed(
    m: Model,
    text: string,
    signal: AbortSignal,
  ): Promise<Metered<number[]>> {
    const res = await this.embedBatch(m, [text], signal);
    return {
      value: res.value[0],
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  }
  async embedBatch(
    m: Model,
    texts: string[],
    signal: AbortSignal,
  ): Promise<Metered<number[][]>> {
    if (texts.length === 0) {
      return { value: [], inputTokens: 0, outputTokens: 0 };
    }
    const payload: Record<string, unknown> = { model: m.id, input: texts };
    if (m.sendDimensions !== false) {
      payload.dimensions = config.AI_EMBED_DIMENSIONS;
    }
    const raw = await this.request('/embeddings', payload, signal);
    const body = z
      .object({
        data: z.array(
          z.object({
            embedding: vector,
            index: z.number().int().nonnegative().optional(),
          }),
        ),
        usage: z.object({ prompt_tokens: count }).optional(),
      })
      .parse(raw);
    if (!body.usage)
      throw new ProviderError(502, false, undefined, 'missing_usage');
    const usage = { inputTokens: body.usage.prompt_tokens, outputTokens: 0 };
    if (body.data.length !== texts.length) {
      throw new ProviderError(502, false, usage, 'unexpected_batch_size');
    }
    let ordered: number[][];
    if (body.data.every((item) => item.index !== undefined)) {
      const slots = new Array<number[] | undefined>(texts.length);
      for (const item of body.data) {
        const idx = item.index!;
        if (idx >= texts.length || slots[idx] !== undefined) {
          throw new ProviderError(
            502,
            false,
            usage,
            'unexpected_batch_indices',
          );
        }
        slots[idx] = item.embedding;
      }
      ordered = slots as number[][];
    } else {
      ordered = body.data.map((item) => item.embedding);
    }
    for (const embedding of ordered) {
      if (embedding.length !== config.AI_EMBED_DIMENSIONS) {
        throw new ProviderError(502, false, usage, 'unsupported_dimensions');
      }
    }
    return {
      value: ordered,
      inputTokens: body.usage.prompt_tokens,
      outputTokens: 0,
    };
  }
}
export class MantleAdapter extends OpenAIAdapter {
  private readonly signer: SignatureV4;
  constructor(p: Provider) {
    super(
      p,
      p.endpoint ?? 'https://bedrock-mantle.' + p.region + '.api.aws/openai/v1',
    );
    this.signer = new SignatureV4({
      credentials: defaultProvider({
        profile: p.credentialEnv ? process.env[p.credentialEnv] : undefined,
      }),
      region: p.region!,
      service: 'bedrock-mantle',
      sha256: Sha256,
    });
  }
  protected async headers({
    url,
    body,
  }: {
    url: URL;
    body: string;
    headers: Record<string, string>;
  }): Promise<Record<string, string>> {
    return (
      await this.signer.sign({
        method: 'POST',
        protocol: url.protocol,
        hostname: url.hostname,
        path: url.pathname,
        headers: { host: url.host, 'content-type': 'application/json' },
        body,
      })
    ).headers;
  }
}
