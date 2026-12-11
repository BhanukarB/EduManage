import { Injectable, OnModuleDestroy } from '@nestjs/common';
import knex, { type Knex } from 'knex';
import { readFileSync } from 'node:fs';
import { types } from 'pg';
import { config } from './config';

// Return PostgreSQL DATE (OID 1082) as raw YYYY-MM-DD strings without local-TZ shifting.
types.setTypeParser(1082, (value: string) => value);

function resolveSslConfig():
  { rejectUnauthorized: boolean; ca?: string } | undefined {
  const mode = config.PGSSLMODE?.toLowerCase();
  const isProd = config.NODE_ENV === 'production';
  const caPath = config.PGSSLROOTCERT || config.NODE_EXTRA_CA_CERTS;
  const ca = caPath ? readFileSync(caPath, 'utf8') : undefined;

  if (!mode && !isProd && !ca) {
    return undefined;
  }
  if (mode === 'disable' && !isProd) {
    return undefined;
  }
  if (mode === 'require' && !isProd && !ca) {
    return { rejectUnauthorized: false };
  }
  return {
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
  };
}

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly pool: Knex;

  constructor() {
    const ssl = resolveSslConfig();
    const url =
      config.PAYMENT_RUNTIME_DATABASE_URL ||
      config.PAYMENT_DATABASE_URL ||
      config.DATABASE_URL;

    const connection = url
      ? {
          connectionString: url,
          ...(ssl ? { ssl } : {}),
          statement_timeout: config.DB_STATEMENT_TIMEOUT_MS,
        }
      : {
          host: config.DB_HOST,
          port: config.DB_PORT,
          database: config.DB_NAME,
          user: config.DB_USER,
          password: config.DB_PASSWORD,
          ...(ssl ? { ssl } : {}),
          statement_timeout: config.DB_STATEMENT_TIMEOUT_MS,
        };

    const min = Math.min(config.DB_POOL_MIN, config.DB_POOL_MAX);
    this.pool = knex({
      client: 'pg',
      connection,
      pool: {
        min,
        max: config.DB_POOL_MAX,
        idleTimeoutMillis: 30000,
      },
    });
  }

  get knex(): Knex {
    return this.pool;
  }

  async ping(): Promise<void> {
    await this.pool.raw('SELECT 1');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.destroy();
  }
}
