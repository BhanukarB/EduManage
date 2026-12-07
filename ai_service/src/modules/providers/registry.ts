import { z } from 'zod';
import { config } from '../common/config';

export const tasks = [
  'transcription',
  'questionGeneration',
  'questionValidation',
  'duplicateCheck',
  'topicExtraction',
  'topicMatch',
  'chat',
  'grounding',
  'publication',
  'embedding',
] as const;
export type Task = (typeof tasks)[number];
export type GenerationTask = Exclude<Task, 'embedding'>;
const name = z.string().min(1);
const positive = z.number().int().positive();
const provider = z.strictObject({
  type: z.enum(['runtime', 'mantle', 'openai']),
  enabled: z.boolean().default(true),
  region: name.optional(),
  endpoint: z.httpUrl().optional(),
  credentialEnv: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
    .optional(),
});
const model = z.strictObject({
  provider: name,
  id: name,
  capabilities: z.array(z.enum(['generation', 'vision', 'embedding'])).min(1),
  inputLimit: positive.default(config.AI_INPUT_TOKENS),
  outputLimit: positive.default(config.AI_OUTPUT_TOKENS),
  pricing: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
  spaceId: name.optional(),
  dimensions: z.array(positive).optional(),
  outputTokenParam: z
    .enum(['max_tokens', 'max_completion_tokens'])
    .default('max_tokens'),
  sendDimensions: z.boolean().default(true),
  structuredOutput: z
    .enum(['none', 'json_object', 'json_schema'])
    .default('none'),
});
const registry = z.strictObject({
  providers: z.record(name, provider),
  models: z.record(name, model),
  routes: z.partialRecord(z.enum(tasks), z.array(name).min(1)),
  defaultGeneration: z.array(name).default([]),
});
export type Provider = z.infer<typeof provider>;
export type Model = z.infer<typeof model>;
export type Registry = z.infer<typeof registry>;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ValidateRegistryOptions {
  env?: Record<string, string | undefined>;
  requireNonZeroPricing?: boolean;
}

export function validateRegistry(
  value: unknown,
  options: ValidateRegistryOptions = {},
): Registry {
  const env = options.env ?? process.env;
  const requireNonZeroPricing =
    options.requireNonZeroPricing ??
    (env.NODE_ENV === 'production' && env.AI_ALLOW_ZERO_COST !== 'true');
  const r = registry.parse(value);
  for (const [providerName, p] of Object.entries(r.providers)) {
    if (p.enabled && (p.type === 'openai' ? !p.endpoint : !p.region))
      throw new Error('Missing provider endpoint or region');
    if (p.enabled && p.credentialEnv && !env[p.credentialEnv]?.trim())
      throw new Error(
        `Missing credential ${p.credentialEnv} for provider ${providerName}`,
      );
    if (p.endpoint) {
      const u = new URL(p.endpoint);
      if (u.search || u.hash || u.username || u.password)
        throw new Error('Invalid inference base URL');
      if (u.protocol !== 'https:' && !LOOPBACK_HOSTS.has(u.hostname))
        throw new Error('Insecure inference endpoint: ' + providerName);
    }
  }
  for (const [modelKey, m] of Object.entries(r.models)) {
    const p = Object.hasOwn(r.providers, m.provider)
      ? r.providers[m.provider]
      : undefined;
    if (!p) throw new Error('Unknown model provider');
    if (
      m.capabilities.includes('embedding') &&
      (!m.spaceId ||
        !m.dimensions?.includes(config.AI_EMBED_DIMENSIONS) ||
        p.type === 'mantle')
    )
      throw new Error('Invalid embedding model configuration');
    if (
      requireNonZeroPricing &&
      p.enabled &&
      (m.capabilities.includes('generation')
        ? m.pricing[0] === 0 && m.pricing[1] === 0
        : m.pricing[0] === 0)
    ) {
      throw new Error(
        'Zero-cost pricing is not allowed for enabled model: ' + modelKey,
      );
    }
  }
  for (const task of tasks) {
    const explicit = r.routes[task];
    const route = explicit ?? (task === 'embedding' ? [] : r.defaultGeneration);
    if (!route.length) throw new Error('Missing route for ' + task);
    const requiredCapabilities: Array<'generation' | 'vision' | 'embedding'> =
      task === 'embedding'
        ? ['embedding']
        : task === 'transcription'
          ? ['generation', 'vision']
          : ['generation'];
    let hasEnabledCompatible = false;
    for (const key of route) {
      const m = Object.hasOwn(r.models, key) ? r.models[key] : undefined;
      if (!m) throw new Error('Unknown model for ' + task);
      const baseCap = task === 'embedding' ? 'embedding' : 'generation';
      if (!m.capabilities.includes(baseCap))
        throw new Error('Invalid model for ' + task);
      if (
        task === 'transcription' &&
        explicit &&
        !m.capabilities.includes('vision')
      )
        throw new Error('Transcription model requires vision capability');
      if (task === 'embedding' && m.spaceId !== r.models[route[0]].spaceId)
        throw new Error('Incompatible embedding fallback');
      const p = r.providers[m.provider];
      if (
        p.enabled &&
        requiredCapabilities.every((cap) => m.capabilities.includes(cap))
      ) {
        hasEnabledCompatible = true;
      }
    }
    if (!hasEnabledCompatible)
      throw new Error('No enabled compatible model for ' + task);
  }
  return r;
}

export function loadRegistry(): Registry {
  if (process.env.AI_MODEL_REGISTRY)
    return validateRegistry(JSON.parse(process.env.AI_MODEL_REGISTRY));
  const env = process.env;
  const prices = (key: string): [number, number] => {
    const parts = (env[key] ?? '0,0').split(',').map((v) => Number(v.trim()));
    if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n) || n < 0))
      throw new Error('Invalid pricing configuration: ' + key);
    return [parts[0], parts[1]];
  };
  return validateRegistry({
    providers: {
      mantle: { type: 'mantle', region: env.AI_GEMMA_REGION ?? 'us-east-1' },
      bedrock: { type: 'runtime', region: env.AI_REGION ?? 'ap-southeast-2' },
    },
    models: {
      primary: {
        provider: 'mantle',
        id: env.AI_PRIMARY_MODEL ?? 'google.gemma-4-e2b',
        capabilities: ['generation', 'vision'],
        pricing: prices('AI_GEMMA_USD_PER_MILLION'),
      },
      fallback: {
        provider: 'bedrock',
        id: env.AI_FALLBACK_MODEL ?? 'amazon.nova-lite-v1:0',
        capabilities: ['generation', 'vision'],
        pricing: prices('AI_NOVA_USD_PER_MILLION'),
      },
      embed: {
        provider: 'bedrock',
        id: 'amazon.titan-embed-text-v2:0',
        capabilities: ['embedding'],
        dimensions: [512],
        spaceId: 'titan-v2-normalized-512',
        pricing: prices('AI_TITAN_USD_PER_MILLION'),
      },
    },
    defaultGeneration: ['primary', 'fallback'],
    routes: { embedding: ['embed'] },
  });
}
