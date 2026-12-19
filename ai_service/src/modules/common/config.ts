import { z } from 'zod';

const positive = (defaultValue: number) =>
  z.coerce.number().int().positive().default(defaultValue);
export const config = z
  .object({
    AI_SIMILARITY_DISTANCE: z.coerce.number().min(0).max(1).default(0.12),
    AI_PORT: positive(3004),
    AI_STORAGE_REGION: z.string().min(1).optional(),
    AI_QUEUE_REGION: z.string().min(1).optional(),
    AI_REGION: z.string().min(1).default('ap-southeast-2'),
    AI_EMBED_DIMENSIONS: z.coerce
      .number()
      .refine((n) => n === 512)
      .default(512),
    AI_TIMEOUT_MS: positive(45000),
    AI_PROVIDER_MAX_ATTEMPTS: positive(3),
    AI_JOB_MAX_ATTEMPTS: positive(3),
    AI_CIRCUIT_THRESHOLD: positive(3),
    AI_CIRCUIT_ACCESS_COOLDOWN_MS: positive(30000),
    AI_CIRCUIT_TRANSIENT_COOLDOWN_MS: positive(15000),
    AI_CIRCUIT_HALF_OPEN_PROBES: positive(1),
    AI_RETRY_BASE_MS: positive(150),
    AI_RETRY_JITTER_MS: z.coerce.number().int().nonnegative().default(50),
    AI_INPUT_TOKENS: positive(16000),
    AI_OUTPUT_TOKENS: positive(3000),
    AI_TEMPERATURE: z.coerce.number().min(0).max(1).default(0.2),
    AI_RETRIEVAL_LIMIT: positive(8),
    AI_UPLOAD_BYTES: positive(16777216),
    AI_MAX_PAGES: positive(200),
    AI_CHUNK_SIZE: positive(1600),
    AI_CHUNK_OVERLAP: z.coerce.number().int().nonnegative().default(200),
    AI_TOPIC_SAMPLE_CHARS: positive(4000),
    AI_GENERATION_BATCH_SIZE: z.coerce.number().int().min(1).max(20).default(2),
    AI_GENERATION_CONCURRENCY: z.coerce
      .number()
      .int()
      .min(1)
      .max(16)
      .default(3),
    AI_SOURCE_GROUP_SIZE: z.coerce.number().int().min(1).max(20).default(4),
    AI_SOURCE_GROUP_MAX_TOKENS: z.coerce
      .number()
      .int()
      .min(256)
      .max(12000)
      .default(2200),
    AI_PROMPT_OVERHEAD_TOKENS: z.coerce
      .number()
      .int()
      .min(200)
      .max(4000)
      .default(700),
    AI_TOPIC_MAX_COSINE_DISTANCE: z.coerce.number().min(0).max(2).default(0.62),
    AI_PRIORITY_CHUNK_SHARE: z.coerce.number().min(0.1).max(0.9).default(0.6),
    AI_MIN_ACCEPTANCE_FOR_SCALE_UP: z.coerce
      .number()
      .min(0.1)
      .max(1)
      .default(0.7),
    AI_GENERATION_MCQ_BATCH_SIZE: z.coerce
      .number()
      .int()
      .min(1)
      .max(10)
      .default(4),
    AI_ADAPTIVE_BATCHING: z.enum(['true', 'false']).default('true'),
    AI_REUSE_SIMILARITY_DISTANCE: z.coerce.number().min(0).max(1).default(0.35),
    AI_DOCUMENT_RETRIEVAL_CHUNKS: z.coerce
      .number()
      .int()
      .min(4)
      .max(200)
      .default(32),
    AI_TOPIC_SUPPORT_CHUNKS: z.coerce.number().int().min(1).max(40).default(8),
    AI_VALIDATION_MAX_TOKENS: z.coerce
      .number()
      .int()
      .min(512)
      .max(12000)
      .default(3500),
    AI_AVOID_STEMS_LIMIT: z.coerce.number().int().min(0).max(50).default(12),
    AI_GENERATION_CANDIDATE_MULTIPLIER: z.coerce
      .number()
      .int()
      .min(1)
      .max(10)
      .default(3),
    AI_GENERATION_MAX_CHUNKS: z.coerce
      .number()
      .int()
      .min(1)
      .max(5000)
      .default(1000),
    AI_VALIDATION_BATCH_SIZE: z.coerce.number().int().min(1).max(20).default(5),
    AI_PAGE_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
    AI_EMBED_BATCH_SIZE: z.coerce.number().int().min(1).max(128).default(32),
    AI_EMBED_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
    AI_LLM_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
    AI_DB_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
    AI_DB_INSERT_BATCH_SIZE: z.coerce
      .number()
      .int()
      .min(1)
      .max(500)
      .default(100),
    AI_PDF_MIN_NATIVE_CHARS: z.coerce
      .number()
      .int()
      .min(0)
      .max(5000)
      .default(48),
    AI_PDF_IMAGE_MIN_WIDTH: z.coerce
      .number()
      .int()
      .min(0)
      .max(2000)
      .default(64),
    AI_PDF_IMAGE_MIN_HEIGHT: z.coerce
      .number()
      .int()
      .min(0)
      .max(2000)
      .default(64),
    AI_PDF_KEYWORD_VISUAL_MAX_CHARS: z.coerce
      .number()
      .int()
      .min(0)
      .max(5000)
      .default(240),
    AI_PROGRESS_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(0)
      .max(60000)
      .default(2000),
    AI_ASYNC_QA_PERSISTENCE: z.enum(['true', 'false']).default('true'),
    AI_ORG_DAILY_TOKEN_LIMIT: positive(500000),
    AI_JOB_MAX_TOKENS: positive(100000),
    AI_JOB_MAX_COST_USD: z.coerce.number().nonnegative().default(1.0),
    AI_MAINTENANCE_MAX_TOKENS: positive(50000),
    AI_MAINTENANCE_MAX_COST_USD: z.coerce.number().nonnegative().default(0.5),
    AI_ALLOW_ZERO_COST: z.enum(['true', 'false']).default('false'),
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
    AI_INGESTION_QUEUE_URL: z.url().optional(),
    AI_INTERNAL_TOKEN: z.string().min(32).optional(),
    AI_INTERNAL_API_URL: z
      .url()
      .refine((url) => new URL(url).protocol === 'https:', 'HTTPS required')
      .optional(),
    AI_LAMBDA_TIME_BUFFER_MS: z.coerce
      .number()
      .int()
      .min(5000)
      .max(300000)
      .default(25000),
  })
  .refine(
    (c) => c.AI_CHUNK_OVERLAP < c.AI_CHUNK_SIZE,
    'Chunk overlap must be smaller than chunk size',
  )
  .parse(process.env);

export function required(value: string | undefined, name: string): string {
  if (!value) throw new Error('Missing configuration: ' + name);
  return value;
}
