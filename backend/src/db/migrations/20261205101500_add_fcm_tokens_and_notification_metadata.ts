import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  const hasTitle = await knex.schema.hasColumn('notifications_table', 'title');
  const hasMetadata = await knex.schema.hasColumn('notifications_table', 'metadata');

  if (!hasTitle || !hasMetadata) {
    await knex.schema.alterTable('notifications_table', (table) => {
      if (!hasTitle) {
        table.text('title').nullable();
      }
      if (!hasMetadata) {
        table.jsonb('metadata').nullable();
      }
    });
  }

  const hasFcmTable = await knex.schema.hasTable('user_fcm_tokens_table');
  if (!hasFcmTable) {
    await knex.schema.createTable('user_fcm_tokens_table', (table) => {
      table.uuid('id').primary().notNullable();
      table
        .uuid('user_id')
        .notNullable()
        .references('id')
        .inTable('users_table')
        .onDelete('CASCADE');
      table.text('token').notNullable().unique();
      table.string('device_type', 32).nullable();
      table.boolean('is_active').notNullable().defaultTo(true);
      table.timestamps(true, true);
      table.index(['user_id', 'is_active'], 'idx_user_fcm_tokens_user_active');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('user_fcm_tokens_table');

  const hasTitle = await knex.schema.hasColumn('notifications_table', 'title');
  const hasMetadata = await knex.schema.hasColumn('notifications_table', 'metadata');
  if (hasTitle || hasMetadata) {
    await knex.schema.alterTable('notifications_table', (table) => {
      if (hasTitle) {
        table.dropColumn('title');
      }
      if (hasMetadata) {
        table.dropColumn('metadata');
      }
    });
  }
}
