import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import knex, { type Knex } from 'knex';
import { config, required } from './config';

@Injectable()
export class Database implements OnModuleInit, OnModuleDestroy {
  private tenantPool?: Knex;
  private writerPool?: Knex;
  private rlsVerified?: Promise<void>;

  async onModuleInit(): Promise<void> {
    if (config.AI_TENANT_DATABASE_URL) {
      await this.verifyTenantRls();
    }
  }

  private getTenantPool(): Knex {
    this.tenantPool ??= knex({
      client: 'pg',
      connection: required(
        config.AI_TENANT_DATABASE_URL,
        'AI_TENANT_DATABASE_URL',
      ),
      pool: { min: 0, max: 5 },
    });
    return this.tenantPool;
  }

  private verifyTenantRls(): Promise<void> {
    const pool = this.getTenantPool();
    this.rlsVerified ??= pool
      .raw<{ rows: { safe: boolean }[] }>(
        `SELECT bool_and(row_security_active(c.oid)) AS safe FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'ai' AND c.relkind = 'r'`,
      )
      .then((res) => {
        if (res.rows[0]?.safe !== true) {
          this.rlsVerified = undefined;
          throw new Error('Tenant database login requires active RLS');
        }
      })
      .catch((err) => {
        this.rlsVerified = undefined;
        throw err;
      });
    return this.rlsVerified;
  }

  async tenant<T>(
    organisation: string,
    work: (trx: Knex.Transaction) => Promise<T>,
  ): Promise<T> {
    const pool = this.getTenantPool();
    await this.verifyTenantRls();
    return pool.transaction(async (trx) => {
      await trx.raw("select set_config('ai.organisation_id', ?, true)", [
        organisation,
      ]);
      return work(trx);
    });
  }

  write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    this.writerPool ??= knex({
      client: 'pg',
      connection: required(
        config.AI_WRITER_DATABASE_URL,
        'AI_WRITER_DATABASE_URL',
      ),
      pool: { min: 0, max: 4 },
    });
    return this.writerPool.transaction(work);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.tenantPool?.destroy(), this.writerPool?.destroy()]);
  }
}
