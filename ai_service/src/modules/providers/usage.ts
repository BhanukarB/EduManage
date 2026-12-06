import { AsyncLocalStorage } from 'node:async_hooks';
import { BadGatewayException, Logger } from '@nestjs/common';
import { config } from '../common/config';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  models: Set<string>;
}

const scope = new AsyncLocalStorage<Usage>();
const log = new Logger('InferenceUsage');

export function recordUsage(model: string, input: number, output: number, latencyMs: number): void {
  const rate =
    model === config.AI_PRIMARY_MODEL
      ? config.AI_GEMMA_USD_PER_MILLION
      : model === config.AI_FALLBACK_MODEL
        ? config.AI_NOVA_USD_PER_MILLION
        : config.AI_TITAN_USD_PER_MILLION;
  const estimatedUsd = (input * rate[0] + output * rate[1]) / 1_000_000;
  const active = scope.getStore();
  if (active) {
    active.inputTokens += input;
    active.outputTokens += output;
    active.estimatedUsd += estimatedUsd;
    active.models.add(model);
  }
  log.log({ model, inputTokens: input, outputTokens: output, latencyMs, ...(rate.some(Boolean) ? { estimatedUsd } : {}) });
  if (active) {
    const totalTokens = active.inputTokens + active.outputTokens;
    if (totalTokens > config.AI_JOB_MAX_TOKENS || (config.AI_JOB_MAX_COST_USD > 0 && active.estimatedUsd > config.AI_JOB_MAX_COST_USD)) {
      throw new BadGatewayException('Job AI budget exceeded');
    }
  }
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

export async function withJobUsage(work: () => Promise<Record<string, unknown>>): Promise<JobUsageOutcome> {
  const usage: Usage = { inputTokens: 0, outputTokens: 0, estimatedUsd: 0, models: new Set() };
  return scope.run(usage, async () => {
    try {
      const result = await work();
      const models = [...usage.models];
      return {
        result: {
          ...result,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          modelId: (result.modelId as string | undefined) ?? models.at(-1) ?? null,
          models,
          estimatedUsd: usage.estimatedUsd || null,
        },
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        modelId: (result.modelId as string | undefined) ?? models.at(-1) ?? null,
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
