import { z } from 'zod';

const positive = (defaultValue: number) => z.coerce.number().int().positive().default(defaultValue);
const rates = z
  .string()
  .default('0,0')
  .transform((v) => v.split(',').map(Number))
  .pipe(z.tuple([z.number().nonnegative(), z.number().nonnegative()]));

export const config = z
  .object({
    AI_GEMMA_USD_PER_MILLION: rates,
    AI_NOVA_USD_PER_MILLION: rates,
    AI_TITAN_USD_PER_MILLION: rates,
    AI_SIMILARITY_DISTANCE: z.coerce.number().min(0).max(1).default(0.12),
    AI_PORT: positive(3004),
    AI_REGION: z.string().min(1).default('ap-southeast-2'),
    AI_GEMMA_REGION: z.string().min(1).default('us-east-1'),
    AI_PRIMARY_MODEL: z.string().default('google.gemma-4-e2b'),
    AI_FALLBACK_MODEL: z.string().default('amazon.nova-lite-v1:0'),
    AI_EMBED_MODEL: z.literal('amazon.titan-embed-text-v2:0').default('amazon.titan-embed-text-v2:0'),
    AI_EMBED_DIMENSIONS: z.coerce.number().refine((n) => n === 512).default(512),
    AI_TIMEOUT_MS: positive(45000),
    AI_MAX_ATTEMPTS: positive(3),
    AI_INPUT_TOKENS: positive(16000),
    AI_OUTPUT_TOKENS: positive(3000),
    AI_TEMPERATURE: z.coerce.number().min(0).max(1).default(0.2),
    AI_RETRIEVAL_LIMIT: positive(8),
    AI_UPLOAD_BYTES: positive(16777216),
    AI_MAX_PAGES: positive(200),
    AI_CHUNK_SIZE: positive(1600),
    AI_CHUNK_OVERLAP: z.coerce.number().int().nonnegative().default(200),
    AI_TOPIC_SAMPLE_CHARS: positive(4000),
    AI_GENERATION_BATCH_SIZE: z.coerce.number().int().min(1).max(10).default(5),
    AI_VALIDATION_BATCH_SIZE: z.coerce.number().int().min(1).max(10).default(5),
    AI_ORG_DAILY_TOKEN_LIMIT: positive(500000),
    AI_JOB_MAX_TOKENS: positive(100000),
    AI_JOB_MAX_COST_USD: z.coerce.number().nonnegative().default(1.0),
    AI_SIGNED_URL_SECONDS: positive(300),
    AI_WORKERS: z.coerce.number().int().min(1).max(8).default(1),
    AI_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
    AI_LEASE_SECONDS: z.coerce.number().int().min(60).max(43200).default(180),
    AI_REQUESTS_PER_MINUTE: positive(60),
    AI_BACKEND_URL: z.url().default('http://127.0.0.1:3003/api'),
    AI_TENANT_DATABASE_URL: z.url().optional(),
    AI_WRITER_DATABASE_URL: z.url().optional(),
    AI_BUCKET: z.string().optional(),
    AI_QUEUE_URL: z.url().optional(),
  })
  .refine((c) => c.AI_CHUNK_OVERLAP < c.AI_CHUNK_SIZE, 'Chunk overlap must be smaller than chunk size')
  .parse(process.env);

export function required(value: string | undefined, name: string): string {
  if (!value) throw new Error('Missing configuration: ' + name);
  return value;
}
