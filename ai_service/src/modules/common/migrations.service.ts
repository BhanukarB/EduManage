import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { join } from 'node:path';
import knex from 'knex';

@Injectable()
export class MigrationsService implements OnModuleInit {
  private readonly log = new Logger(MigrationsService.name);

  async onModuleInit(): Promise<void> {
    if (process.env.AI_AUTO_MIGRATE === 'false') {
      this.log.log('Automatic AI migrations disabled (AI_AUTO_MIGRATE=false)');
      return;
    }

    const connection =
      process.env.DATABASE_URL ||
      (process.env.DB_HOST && process.env.DB_NAME
        ? {
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT || 5432),
            database: process.env.DB_NAME,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
          }
        : undefined);

    if (!connection) {
      this.log.warn('Skipping automatic AI migrations: DATABASE_URL or DB_HOST/DB_NAME not configured');
      return;
    }

    const db = knex({ client: 'pg', connection });
    try {
      const [batch, migrations] = await db.migrate.latest({
        directory: join(__dirname, '../../db/migrations'),
        loadExtensions: ['.js'],
        schemaName: 'public',
        tableName: 'ai_knex_migrations',
      });
      if (migrations.length > 0) {
        this.log.log(`Applied AI migration batch ${batch}: ${migrations.join(', ')}`);
      } else {
        this.log.log('AI database migrations are up to date');
      }
    } finally {
      await db.destroy();
    }
  }
}
