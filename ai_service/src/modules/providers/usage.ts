import { AsyncLocalStorage } from 'node:async_hooks';
import { Logger } from '@nestjs/common';
import { config } from '../common/config';
interface Usage {
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  models: Set<string>;
}
const scope = new AsyncLocalStorage<Usage>();
const log = new Logger('InferenceUsage');
export function recordUsage(
  model: string,
  input: number,
  output: number,
  latencyMs: number,
): void {
  const rate =
    model === config.AI_PRIMARY_MODEL
      ? config.AI_GEMMA_USD_PER_MILLION
      : model === config.AI_FALLBACK_MODEL
        ? config.AI_NOVA_USD_PER_MILLION
        : config.AI_TITAN_USD_PER_MILLION;
  const estimatedUsd = (input * rate[0] + output * rate[1]) / 1000000;
  const active = scope.getStore();
  if (active) {
    active.inputTokens += input;
    active.outputTokens += output;
    active.estimatedUsd += estimatedUsd;
    active.models.add(model);
  }
  log.log({
    model,
    inputTokens: input,
    outputTokens: output,
    latencyMs,
    ...(rate.some(Boolean) ? { estimatedUsd } : {}),
  });
}
export async function withJobUsage(
  work: () => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const usage: Usage = {
    inputTokens: 0,
    outputTokens: 0,
    estimatedUsd: 0,
    models: new Set(),
  };
  return scope.run(usage, async () => {
    const result = await work();
    return {
      ...result,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      modelId: result.modelId ?? [...usage.models].at(-1),
      models: [...usage.models],
      estimatedUsd: usage.estimatedUsd || null,
    };
  });
}
