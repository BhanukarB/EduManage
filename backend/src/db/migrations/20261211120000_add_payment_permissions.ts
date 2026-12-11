import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';

const ALL_PAYMENT_PERMISSIONS = [
  'payment_fee_rule_manage',
  'payment_fee_rule_read',
  'payment_invoice_create',
  'payment_invoice_read',
  'payment_invoice_void',
  'payment_collect',
  'payment_transaction_read',
  'payment_reminder_send',
] as const;

export async function up(knex: Knex): Promise<void> {
  for (const permission of ALL_PAYMENT_PERMISSIONS) {
    await knex('permissions_table')
      .insert({ id: randomUUID(), permission })
      .onConflict('permission')
      .ignore();
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex('permissions_table')
    .whereIn('permission', [...ALL_PAYMENT_PERMISSIONS])
    .del();
}
