import type { Knex } from 'knex';

const TABLES = ['organisations', 'branches', 'users_table'] as const;

export async function up(knex: Knex): Promise<void> {
  for (const tableName of TABLES) {
    const hasImages = await knex.schema.hasColumn(tableName, 'images');
    if (!hasImages) {
      await knex.schema.alterTable(tableName, (table) => {
        table.specificType('images', 'text[]').notNullable().defaultTo(knex.raw('ARRAY[]::text[]'));
      });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const tableName of TABLES) {
    const hasImages = await knex.schema.hasColumn(tableName, 'images');
    if (hasImages) {
      await knex.schema.alterTable(tableName, (table) => {
        table.dropColumn('images');
      });
    }
  }
}
