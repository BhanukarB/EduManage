import knex, { type Knex } from 'knex';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'path';

// Knex is constructed during module evaluation, before Nest's ConfigModule starts.
// Load the project-root env file first so migrations and repositories see the same config.
loadEnv({ path: resolve(__dirname, '../../../../.env') });

export interface PoolConfig {
  min: number;
  max: number;
  idleTimeoutMillis: number;
}

function parsePoolSize(value: string | undefined, fallback: number, minAllowed: number): number {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minAllowed) {
    return fallback;
  }
  return parsed;
}

export function resolvePoolConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const max = parsePoolSize(env.DB_POOL_MAX, 5, 1);
  const min = Math.min(parsePoolSize(env.DB_POOL_MIN, 0, 0), max);
  return {
    min,
    max,
    idleTimeoutMillis: 30000,
  };
}

const connection: Knex.Config = {
  client: 'pg',
  connection: process.env.DATABASE_URL || {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ...(process.env.PGSSLMODE === 'verify-full'
      ? { ssl: { rejectUnauthorized: true } }
      : {}),
  },
  pool: resolvePoolConfig(),
};

const globalForKnex = globalThis as typeof globalThis & {
  __classManageKnex?: Knex;
};

const knexConnection: Knex = globalForKnex.__classManageKnex ?? knex(connection);
if (!globalForKnex.__classManageKnex) {
  globalForKnex.__classManageKnex = knexConnection;
}

export default knexConnection;
