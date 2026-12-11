import { Injectable, OnModuleDestroy } from '@nestjs/common';
import knex, { type Knex } from 'knex';
import { config } from './config';

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly pool: Knex;

  constructor() {
    const ssl =
      config.PGSSLMODE === 'verify-full'
        ? { rejectUnauthorized: true }
        : config.PGSSLMODE === 'require'
          ? { rejectUnauthorized: false }
          : undefined;

    const connection = config.PAYMENT_DATABASE_URL ||
      config.DATABASE_URL || {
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
