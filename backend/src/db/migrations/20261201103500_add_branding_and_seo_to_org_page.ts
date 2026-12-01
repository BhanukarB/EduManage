import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  const hasPrimaryColor = await knex.schema.hasColumn('org_page_table', 'primary_color');
  const hasSeoMetadata = await knex.schema.hasColumn('org_page_table', 'seo_metadata');

  await knex.schema.alterTable('org_page_table', (table) => {
    if (!hasPrimaryColor) {
      table.string('primary_color', 32).nullable();
    }
    if (!hasSeoMetadata) {
      table.jsonb('seo_metadata').nullable();
    }
  });
}

export async function down(knex: Knex): Promise<void> {
  const hasPrimaryColor = await knex.schema.hasColumn('org_page_table', 'primary_color');
  const hasSeoMetadata = await knex.schema.hasColumn('org_page_table', 'seo_metadata');

  await knex.schema.alterTable('org_page_table', (table) => {
    if (hasPrimaryColor) {
      table.dropColumn('primary_color');
    }
    if (hasSeoMetadata) {
      table.dropColumn('seo_metadata');
    }
  });
}
