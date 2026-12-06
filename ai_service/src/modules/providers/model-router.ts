import { DailyAccounting } from './accounting';
import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  Models,
  SYSTEM_PROMPT,
  type Completion,
  type Embedding,
  type Prompt,
} from './models';
import {
  loadRegistry,
  type Model,
  type GenerationTask,
  type Task,
} from './registry';
import {
  OpenAIAdapter,
  MantleAdapter,
  RuntimeAdapter,
  ProviderError,
  type Adapter,
  type Metered,
} from './adapters';
import { checkBudget, recordUsage } from './usage';
import { config } from '../common/config';

function classify(
  error: unknown,
): 'access' | 'input' | 'safety' | 'transient' | 'response' {
  const aws = z
    .object({ $metadata: z.object({ httpStatusCode: z.number() }) })
    .safeParse(error);
  const status =
    error instanceof ProviderError
      ? error.status
      : aws.data?.$metadata.httpStatusCode;
  if (error instanceof ProviderError && error.safety) return 'safety';
  if (
    status === 401 ||
    status === 403 ||
    status === 404 ||
    (error instanceof Error && error.name === 'CredentialsProviderError')
  )
    return 'access';
  if (status && [400, 413, 422].includes(status)) return 'input';
  if (
    status === 429 ||
    status === 408 ||
    (status && status >= 500) ||
    (error instanceof Error &&
      ['TypeError', 'AbortError', 'TimeoutError'].includes(error.name))
  )
    return 'transient';
  return 'response';
}

export class ModelRouter extends Models {
  private readonly adapters = new Map<string, Adapter>();
  private readonly failures = new Map<
    string,
    { count: number; until: number }
  >();
  constructor(
    private readonly registry = loadRegistry(),
    private readonly accounting?: DailyAccounting,
  ) {
    super();
  }
  private adapter(m: Model): Adapter {
    let adapter = this.adapters.get(m.provider);
    const p = this.registry.providers[m.provider];
    if (p.credentialEnv && !process.env[p.credentialEnv])
      throw new ProviderError(401);
    if (!adapter) {
      adapter =
        p.type === 'openai'
          ? new OpenAIAdapter(p)
          : p.type === 'mantle'
            ? new MantleAdapter(p)
            : new RuntimeAdapter(p);
      this.adapters.set(m.provider, adapter);
    }
    return adapter;
  }
  private async route<T, U>(
    task: Task,
    input: number,
    vision: boolean,
    invoke: (a: Adapter, m: Model, s: AbortSignal) => Promise<Metered<T>>,
    decode: (value: T, m: Model) => U,
  ): Promise<Completion<U>> {
    const route = this.registry.routes[task] ?? this.registry.defaultGeneration;
    const candidates = route
      .map((key) => this.registry.models[key])
      .filter(
        (m) =>
          this.registry.providers[m.provider].enabled &&
          (!vision || m.capabilities.includes('vision')),
      );
    if (!candidates.length)
      throw new ServiceUnavailableException(
        'No enabled model supports ' + task,
      );
    if (candidates.every((m) => input > m.inputLimit))
      throw new BadRequestException('Input exceeds model token limit');
    let last = 'unavailable';
    for (const m of candidates) {
      const identity = m.provider + '/' + m.id;
      if (
        input > m.inputLimit ||
        (this.failures.get(identity)?.until ?? 0) > Date.now()
      )
        continue;
      for (let i = 0; i < config.AI_MAX_ATTEMPTS; i++) {
        checkBudget(input, task === 'embedding' ? 0 : m.outputLimit, m.pricing);
        const output = task === 'embedding' ? 0 : m.outputLimit;
        const settle = await this.accounting?.reserve(input, output);
        const start = Date.now();
        let result: Metered<T>;
        try {
          const signal = AbortSignal.timeout(config.AI_TIMEOUT_MS);
          const timeout = new Promise<never>((_, reject) => {
            signal.addEventListener(
              'abort',
              () =>
                reject(new DOMException('Inference timed out', 'TimeoutError')),
              { once: true },
            );
          });
          result = await Promise.race([
            invoke(this.adapter(m), m, signal),
            timeout,
          ]);
        } catch (error) {
          last = classify(error);
          const uncertain =
            last === 'transient' || last === 'response' || last === 'safety';
          const reported =
            error instanceof ProviderError ? error.usage : undefined;
          const chargedInput = reported?.inputTokens ?? (uncertain ? input : 0);
          const chargedOutput =
            reported?.outputTokens ?? (uncertain ? output : 0);
          await settle?.(chargedInput, chargedOutput);
          if (uncertain)
            recordUsage(
              identity,
              chargedInput,
              chargedOutput,
              Date.now() - start,
              m.pricing,
            );
          if (last === 'input')
            throw new BadRequestException('Invalid inference input');
          if (last === 'safety')
            throw new HttpException('Inference safety rejection', 422);
          if (last === 'access' || last === 'transient') {
            const count = (this.failures.get(identity)?.count ?? 0) + 1;
            this.failures.set(identity, {
              count,
              until: count >= 3 ? Date.now() + 30000 : 0,
            });
            if (
              last === 'transient' &&
              count < 3 &&
              i + 1 < config.AI_MAX_ATTEMPTS
            ) {
              await delay(150 * 2 ** i);
              continue;
            }
          }
          break;
        }
        await settle?.(result.inputTokens, result.outputTokens);
        this.failures.delete(identity);
        recordUsage(
          identity,
          result.inputTokens,
          result.outputTokens,
          Date.now() - start,
          m.pricing,
        );
        checkBudget(0, 0, m.pricing);
        try {
          return { ...result, model: identity, value: decode(result.value, m) };
        } catch {
          last = 'invalid output';
          break;
        }
      }
    }
    throw new BadGatewayException('Inference failed: ' + last);
  }
  generate<T>(
    task: GenerationTask,
    p: Prompt,
    decode: (text: string) => T,
  ): Promise<Completion<T>> {
    const input =
      Math.ceil(Buffer.byteLength(SYSTEM_PROMPT + p.instruction + p.data) / 3) +
      (p.images?.length ?? 0) * 1600;
    return this.route(
      task,
      input,
      !!p.images?.length,
      (a, m, s) => a.generate(m, p, s),
      decode,
    );
  }
  async embed(task: 'embedding', text: string): Promise<Embedding> {
    return (
      await this.route(
        task,
        Math.ceil(Buffer.byteLength(text) / 3),
        false,
        (a, m, s) => a.embed(m, text, s),
        (vector, m) => ({
          vector,
          provider: m.provider,
          model: m.id,
          spaceId: m.spaceId!,
          dimensions: vector.length,
        }),
      )
    ).value;
  }
}
