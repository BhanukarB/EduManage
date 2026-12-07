import { remainingTimeout } from '../common/deadline';
import { mapWithConcurrency } from '../common/concurrency';
import type { UsageAccountant } from './accounting';
import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Logger,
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
    error instanceof Error &&
    error.name === 'ValidationException' &&
    /operation not allowed/i.test(error.message)
  )
    return 'access';
  if (
    status === 401 ||
    status === 403 ||
    status === 404 ||
    (error instanceof Error && error.name === 'CredentialsProviderError')
  )
    return 'access';
  if (status && [400, 413, 422].includes(status)) return 'input';
  if (
    error instanceof ProviderError &&
    error.reason &&
    [
      'truncated',
      'missing_usage',
      'unexpected_finish_reason',
      'unsupported_dimensions',
      'unexpected_batch_size',
      'unexpected_batch_indices',
    ].includes(error.reason)
  )
    return 'response';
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

export function estimateTokens(text: string, images?: Uint8Array[]): number {
  return (
    Math.max(1, Math.ceil(Buffer.byteLength(text) / 3) + 32) +
    (images?.length ?? 0) * 1600
  );
}

interface CircuitState {
  count: number;
  until: number;
  probing: number;
}

export type InferenceFailureReason =
  | 'truncated'
  | 'invalid_output'
  | 'response'
  | 'transient'
  | 'access'
  | 'unavailable';

export class InferenceFailureException extends BadGatewayException {
  constructor(
    readonly reason: InferenceFailureReason,
    message: string,
  ) {
    super(message);
  }
}

interface ValidationDiagnostics {
  responseValidationFailure: string;
  missingSchemaFields?: string[];
  schemaIssues?: Array<{ path: string; code: string }>;
}

function summarizeValidationError(error: unknown): ValidationDiagnostics {
  if (error instanceof SyntaxError) {
    return { responseValidationFailure: 'json_parse_error' };
  }
  if (error instanceof z.ZodError) {
    const missingSchemaFields: string[] = [];
    const schemaIssues: Array<{ path: string; code: string }> = [];
    for (const issue of error.issues.slice(0, 12)) {
      const path = issue.path.length ? issue.path.join('.') : '(root)';
      schemaIssues.push({ path, code: issue.code });
      if (
        issue.code === 'invalid_type' &&
        /received undefined/i.test(issue.message)
      ) {
        missingSchemaFields.push(path);
      }
    }
    return {
      responseValidationFailure: 'schema_validation_error',
      ...(missingSchemaFields.length
        ? { missingSchemaFields: [...new Set(missingSchemaFields)] }
        : {}),
      ...(schemaIssues.length ? { schemaIssues } : {}),
    };
  }
  return {
    responseValidationFailure:
      error instanceof Error ? error.name : 'decode_error',
  };
}

export class ModelRouter extends Models {
  private readonly log = new Logger('ModelRouter');
  private readonly adapters = new Map<string, Adapter>();
  private readonly failures = new Map<string, CircuitState>();
  constructor(
    private readonly registry = loadRegistry(),
    private readonly accounting?: UsageAccountant,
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
    let lastReason: InferenceFailureReason = 'unavailable';
    for (
      let candidateIdx = 0;
      candidateIdx < candidates.length;
      candidateIdx++
    ) {
      const m = candidates[candidateIdx];
      const identity = m.provider + '/' + m.id;
      if (input > m.inputLimit) continue;
      const state = this.failures.get(identity);
      const now = Date.now();
      if (state && state.until > now) continue;
      const isHalfOpen = Boolean(
        state && state.until > 0 && state.until <= now,
      );
      if (isHalfOpen && state!.probing >= config.AI_CIRCUIT_HALF_OPEN_PROBES)
        continue;
      if (isHalfOpen && state) state.probing++;
      try {
        for (let i = 0; i < config.AI_PROVIDER_MAX_ATTEMPTS; i++) {
          remainingTimeout(config.AI_TIMEOUT_MS);
          checkBudget(
            input,
            task === 'embedding' ? 0 : m.outputLimit,
            m.pricing,
          );
          const output = task === 'embedding' ? 0 : m.outputLimit;
          const settle = await this.accounting?.reserve(
            input,
            output,
            identity,
          );
          const start = Date.now();
          let result: Metered<T>;
          try {
            const signal = AbortSignal.timeout(
              remainingTimeout(config.AI_TIMEOUT_MS),
            );
            const timeout = new Promise<never>((_, reject) => {
              signal.addEventListener(
                'abort',
                () =>
                  reject(
                    new DOMException('Inference timed out', 'TimeoutError'),
                  ),
                { once: true },
              );
            });
            result = await Promise.race([
              invoke(this.adapter(m), m, signal),
              timeout,
            ]);
          } catch (error) {
            last = classify(error);
            const providerReason =
              error instanceof ProviderError ? error.reason : undefined;
            const finishReason =
              error instanceof ProviderError ? error.finishReason : undefined;
            if (providerReason === 'truncated') {
              lastReason = 'truncated';
            } else if (last === 'transient' || last === 'access') {
              lastReason = last;
            } else {
              lastReason = 'response';
            }
            const uncertain =
              last === 'transient' ||
              last === 'response' ||
              last === 'truncated' ||
              last === 'safety';
            const reported =
              error instanceof ProviderError ? error.usage : undefined;
            const chargedInput =
              reported?.inputTokens ?? (uncertain ? input : 0);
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
                task === 'embedding' ? 'embedding' : 'inference',
              );
            const willRetrySameModel =
              last === 'transient' &&
              !(
                isHalfOpen ||
                (this.failures.get(identity)?.count ?? 0) + 1 >=
                  config.AI_CIRCUIT_THRESHOLD
              ) &&
              i + 1 < config.AI_PROVIDER_MAX_ATTEMPTS;
            const hasNextCandidate = candidateIdx + 1 < candidates.length;
            this.log.warn({
              event: 'model_router_diagnostic',
              task,
              provider: m.provider,
              model: m.id,
              attempt: i + 1,
              finishReason: finishReason ?? null,
              responseValidationFailure:
                providerReason ??
                (error instanceof Error ? error.name : 'provider_error'),
              missingSchemaFields: [],
              inputTokens: chargedInput,
              outputTokens: chargedOutput,
              retryReason:
                providerReason === 'truncated' ? 'truncated_output' : last,
              willRetry:
                last !== 'input' &&
                last !== 'safety' &&
                (willRetrySameModel || hasNextCandidate),
            });
            if (last === 'input')
              throw new BadRequestException('Invalid inference input');
            if (last === 'safety')
              throw new HttpException('Inference safety rejection', 422);
            if (last === 'access' || last === 'transient') {
              const prev = this.failures.get(identity);
              const count = (prev?.count ?? 0) + 1;
              const cooldown =
                last === 'access'
                  ? config.AI_CIRCUIT_ACCESS_COOLDOWN_MS
                  : config.AI_CIRCUIT_TRANSIENT_COOLDOWN_MS;
              const open = isHalfOpen || count >= config.AI_CIRCUIT_THRESHOLD;
              this.failures.set(identity, {
                count,
                until: open ? Date.now() + cooldown : 0,
                probing: prev?.probing ?? 0,
              });
              if (
                last === 'transient' &&
                !open &&
                i + 1 < config.AI_PROVIDER_MAX_ATTEMPTS
              ) {
                const base = config.AI_RETRY_BASE_MS * 2 ** i;
                const jitter =
                  config.AI_RETRY_JITTER_MS > 0
                    ? Math.floor(Math.random() * config.AI_RETRY_JITTER_MS)
                    : 0;
                await delay(remainingTimeout(base + jitter));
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
            task === 'embedding' ? 'embedding' : 'inference',
          );
          checkBudget(0, 0, m.pricing);
          try {
            return {
              ...result,
              model: identity,
              value: decode(result.value, m),
            };
          } catch (decodeError) {
            last = 'invalid output';
            lastReason = 'invalid_output';
            const diag = summarizeValidationError(decodeError);
            this.log.warn({
              event: 'model_router_diagnostic',
              task,
              provider: m.provider,
              model: m.id,
              attempt: i + 1,
              finishReason: result.finishReason ?? null,
              responseValidationFailure: diag.responseValidationFailure,
              missingSchemaFields: diag.missingSchemaFields ?? [],
              ...(diag.schemaIssues ? { schemaIssues: diag.schemaIssues } : {}),
              inputTokens: result.inputTokens,
              outputTokens: result.outputTokens,
              retryReason: diag.responseValidationFailure,
              willRetry: candidateIdx + 1 < candidates.length,
            });
            break;
          }
        }
      } finally {
        const current = this.failures.get(identity);
        if (isHalfOpen && current && current.probing > 0) {
          current.probing--;
        }
      }
    }
    throw new InferenceFailureException(
      lastReason,
      'Inference failed: ' + last,
    );
  }
  generate<T>(
    task: GenerationTask,
    p: Prompt,
    decode: (text: string) => T,
  ): Promise<Completion<T>> {
    const input = estimateTokens(
      SYSTEM_PROMPT + ' ' + p.instruction + '\n' + p.data,
      p.images,
    );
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
        estimateTokens(text),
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

  override async embedBatch(
    task: 'embedding',
    texts: string[],
  ): Promise<Embedding[]> {
    if (texts.length === 0) return [];
    if (texts.length === 1) return [await this.embed(task, texts[0])];

    const route = this.registry.routes[task] ?? [];
    const enabledCandidates = route
      .map((key) => this.registry.models[key])
      .filter((m) => m && this.registry.providers[m.provider].enabled);
    if (!enabledCandidates.length) {
      throw new ServiceUnavailableException(
        'No enabled model supports ' + task,
      );
    }

    const minInputLimit = Math.min(
      ...enabledCandidates.map((m) => m.inputLimit),
    );
    const maxBatchSize = config.AI_EMBED_BATCH_SIZE;
    const maxBatchBytes = 1_500_000;

    const batches: Array<{ texts: string[]; estimatedTokens: number }> = [];
    let currentTexts: string[] = [];
    let currentTokens = 0;
    let currentBytes = 0;

    for (const text of texts) {
      const tokens = estimateTokens(text);
      const bytes = Buffer.byteLength(text, 'utf8');
      if (
        currentTexts.length > 0 &&
        (currentTexts.length >= maxBatchSize ||
          currentTokens + tokens > minInputLimit ||
          currentBytes + bytes > maxBatchBytes)
      ) {
        batches.push({ texts: currentTexts, estimatedTokens: currentTokens });
        currentTexts = [];
        currentTokens = 0;
        currentBytes = 0;
      }
      currentTexts.push(text);
      currentTokens += tokens;
      currentBytes += bytes;
    }
    if (currentTexts.length > 0) {
      batches.push({ texts: currentTexts, estimatedTokens: currentTokens });
    }

    const batchEmbeddings = await mapWithConcurrency(
      batches,
      config.AI_EMBED_CONCURRENCY,
      async (batch) => {
        const completion = await this.route(
          task,
          batch.estimatedTokens,
          false,
          async (a, m, s) => {
            if (a.embedBatch) {
              return a.embedBatch(m, batch.texts, s);
            }
            const items = await mapWithConcurrency(
              batch.texts,
              config.AI_EMBED_CONCURRENCY,
              (text) => a.embed(m, text, s),
              s,
            );
            return {
              value: items.map((item) => item.value),
              inputTokens: items.reduce(
                (sum, item) => sum + item.inputTokens,
                0,
              ),
              outputTokens: items.reduce(
                (sum, item) => sum + item.outputTokens,
                0,
              ),
            };
          },
          (vectors, m) =>
            vectors.map((vector) => {
              if (vector.length !== config.AI_EMBED_DIMENSIONS) {
                throw new ProviderError(
                  502,
                  false,
                  undefined,
                  'unsupported_dimensions',
                );
              }
              return {
                vector,
                provider: m.provider,
                model: m.id,
                spaceId: m.spaceId!,
                dimensions: vector.length,
              };
            }),
        );
        return completion.value;
      },
    );
    return batchEmbeddings.flat();
  }
}
