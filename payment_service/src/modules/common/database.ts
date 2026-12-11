import { Injectable, OnModuleDestroy } from '@nestjs/common';
import knex, { type Knex } from 'knex';
import { config } from './config';

@Injectable()
export class Database implements OnModuleDestroy {
  private readonly pool: Knex;

  constructor() {
    const connection = config.PAYMENT_DATABASE_URL ||
      config.DATABASE_URL || {
        host: config.DB_HOST,
        port: config.DB_PORT,
        database: config.DB_NAME,
        user: config.DB_USER,
        password: config.DB_PASSWORD,
      };

    this.pool = knex({
      client: 'pg',
      connection,
      pool: {
        min: config.DB_POOL_MIN,
        max: config.DB_POOL_MAX,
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
