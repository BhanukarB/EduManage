import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('verification_codes_table', (table) => {
    table.uuid('id').primary().notNullable();
    table.uuid('user_id').notNullable().references('id').inTable('users_table').onDelete('CASCADE');
    table.integer('channel').notNullable();
    table.integer('verification_type').notNullable();
    table.text('encrypted_code').notNullable();
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('expires_at').notNullable();
    table.timestamp('verified_at').nullable();

    table.index(['user_id', 'verification_type', 'channel'], 'idx_verification_codes_user_type_channel');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('verification_codes_table');
}
