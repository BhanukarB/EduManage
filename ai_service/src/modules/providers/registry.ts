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

export function validateRegistry(value: unknown): Registry {
  const r = registry.parse(value);
  for (const p of Object.values(r.providers)) {
    if (p.enabled && (p.type === 'openai' ? !p.endpoint : !p.region))
      throw new Error('Missing provider endpoint or region');
    if (
      p.endpoint &&
      (new URL(p.endpoint).search ||
        new URL(p.endpoint).hash ||
        new URL(p.endpoint).username ||
        new URL(p.endpoint).password)
    )
      throw new Error('Invalid inference base URL');
  }
  for (const m of Object.values(r.models)) {
    const p = Object.hasOwn(r.providers, m.provider)
      ? r.providers[m.provider]
      : undefined;
    if (!p) throw new Error('Unknown model provider');
    if (
      m.capabilities.includes('embedding') &&
      (!m.spaceId || !m.dimensions?.includes(512) || p.type === 'mantle')
    )
      throw new Error('Invalid embedding model configuration');
  }
  for (const task of tasks) {
    const route =
      r.routes[task] ?? (task === 'embedding' ? [] : r.defaultGeneration);
    if (!route.length) throw new Error('Missing route for ' + task);
    for (const key of route) {
      const m = r.models[key];
      if (
        !m?.capabilities.includes(
          task === 'embedding' ? 'embedding' : 'generation',
        )
      )
        throw new Error('Invalid model for ' + task);
      if (task === 'embedding' && m.spaceId !== r.models[route[0]].spaceId)
        throw new Error('Incompatible embedding fallback');
    }
  }
  return r;
}

export function loadRegistry(): Registry {
  if (process.env.AI_MODEL_REGISTRY)
    return validateRegistry(JSON.parse(process.env.AI_MODEL_REGISTRY));
  const env = process.env;
  const prices = (key: string): number[] =>
    (env[key] ?? '0,0').split(',').map(Number);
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
