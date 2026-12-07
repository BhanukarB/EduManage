import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpException, Logger } from '@nestjs/common';
import { config } from '../common/config';

export interface Usage {
  previousTokens: number;
  previousCost: number;
  tokenLimit: number;
  costLimit: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  models: Set<string>;
  providerRequests: number;
  embeddingRequests: number;
  inferenceRequests: number;
  embeddingTokens: number;
  inferenceInputTokens: number;
  inferenceOutputTokens: number;
  embeddingMs: number;
  inferenceMs: number;
}

export interface UsageSnapshot {
  providerRequests: number;
  embeddingRequests: number;
  inferenceRequests: number;
  inputTokens: number;
  outputTokens: number;
  embeddingTokens: number;
  inferenceInputTokens: number;
  inferenceOutputTokens: number;
  embeddingMs: number;
  inferenceMs: number;
  estimatedUsd: number;
  models: string[];
}

const scope = new AsyncLocalStorage<Usage>();
const log = new Logger('InferenceUsage');

export function checkBudget(
  input: number,
  output: number,
  rate: [number, number],
): void {
  const u = scope.getStore();
  const cost = (input * rate[0] + output * rate[1]) / 1_000_000;
  if (
    u &&
    (u.inputTokens + u.outputTokens + input + output + u.previousTokens >
      u.tokenLimit ||
      (u.costLimit > 0 && u.estimatedUsd + u.previousCost + cost > u.costLimit))
  )
    throw new HttpException('AI budget exhausted', 429);
}

export function recordUsage(
  model: string,
  input: number,
  output: number,
  latencyMs: number,
  rate: [number, number],
  kind: 'embedding' | 'inference' = output === 0 ? 'embedding' : 'inference',
): void {
  const estimatedUsd = (input * rate[0] + output * rate[1]) / 1_000_000;
  const active = scope.getStore();
  if (active) {
    active.inputTokens += input;
    active.outputTokens += output;
    active.estimatedUsd += estimatedUsd;
    active.models.add(model);
    active.providerRequests += 1;
    if (kind === 'embedding') {
      active.embeddingRequests += 1;
      active.embeddingTokens += input;
      active.embeddingMs += latencyMs;
    } else {
      active.inferenceRequests += 1;
      active.inferenceInputTokens += input;
      active.inferenceOutputTokens += output;
      active.inferenceMs += latencyMs;
    }
  }
  log.log({
    model,
    kind,
    inputTokens: input,
    outputTokens: output,
    latencyMs,
    ...(rate.some(Boolean) ? { estimatedUsd } : {}),
  });
}

export function getUsageSnapshot(): UsageSnapshot | undefined {
  const active = scope.getStore();
  if (!active) return undefined;
  return {
    providerRequests: active.providerRequests,
    embeddingRequests: active.embeddingRequests,
    inferenceRequests: active.inferenceRequests,
    inputTokens: active.inputTokens,
    outputTokens: active.outputTokens,
    embeddingTokens: active.embeddingTokens,
    inferenceInputTokens: active.inferenceInputTokens,
    inferenceOutputTokens: active.inferenceOutputTokens,
    embeddingMs: active.embeddingMs,
    inferenceMs: active.inferenceMs,
    estimatedUsd: active.estimatedUsd,
    models: [...active.models],
  };
}

function emptyUsage(
  previousTokens: number,
  previousCost: number,
  tokenLimit: number,
  costLimit: number,
): Usage {
  return {
    previousTokens,
    previousCost,
    tokenLimit,
    costLimit,
    inputTokens: 0,
    outputTokens: 0,
    estimatedUsd: 0,
    models: new Set(),
    providerRequests: 0,
    embeddingRequests: 0,
    inferenceRequests: 0,
    embeddingTokens: 0,
    inferenceInputTokens: 0,
    inferenceOutputTokens: 0,
    embeddingMs: 0,
    inferenceMs: 0,
  };
}

export function withUsageScope<T>(work: () => T): T {
  return scope.run(
    emptyUsage(0, 0, config.AI_JOB_MAX_TOKENS, config.AI_JOB_MAX_COST_USD),
    work,
  );
}

export interface JobUsageOutcome {
  result: Record<string, unknown> | null;
  inputTokens: number;
  outputTokens: number;
  modelId: string | null;
  models: string[];
  estimatedUsd: number | null;
  error?: unknown;
}

export async function withJobUsage(
  work: () => Promise<Record<string, unknown>>,
  previousTokens = 0,
  previousCost = 0,
  tokenLimit = config.AI_JOB_MAX_TOKENS,
  costLimit = config.AI_JOB_MAX_COST_USD,
): Promise<JobUsageOutcome> {
  const usage = emptyUsage(previousTokens, previousCost, tokenLimit, costLimit);
  return scope.run(usage, async () => {
    try {
      const result = await work();
      const models = [...usage.models];
      return {
        result: {
          ...result,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          modelId:
            (result.modelId as string | undefined) ?? models.at(-1) ?? null,
          models,
          estimatedUsd: usage.estimatedUsd || null,
        },
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        modelId:
          (result.modelId as string | undefined) ?? models.at(-1) ?? null,
        models,
        estimatedUsd: usage.estimatedUsd || null,
      };
    } catch (error) {
      const models = [...usage.models];
      return {
        result: null,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        modelId: models.at(-1) ?? null,
        models,
        estimatedUsd: usage.estimatedUsd || null,
        error,
      };
    }
  });
}
