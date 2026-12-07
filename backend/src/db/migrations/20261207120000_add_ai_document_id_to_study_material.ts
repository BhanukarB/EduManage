import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('study_material_table', (table) => {
    table.uuid('ai_document_id').nullable();
    table.index(['ai_document_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('study_material_table', (table) => {
    table.dropIndex(['ai_document_id']);
    table.dropColumn('ai_document_id');
  });
}
