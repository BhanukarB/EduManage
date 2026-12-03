import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users_table', (table) => {
    table.boolean('email_verified').notNullable().defaultTo(false);
    table.boolean('phone_verified').notNullable().defaultTo(false);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users_table', (table) => {
    table.dropColumn('phone_verified');
    table.dropColumn('email_verified');
  });
}
