import type { Knex } from 'knex';

export const config = {
  transaction: true,
};

const SCHEMA = 'payment';

const POSITIVE_AMOUNT_TABLES = [
  'fee_rules',
  'invoices',
  'payment_orders',
  'payments',
  'refunds',
  'payment_transfers',
] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);

  await knex.schema
    .withSchema(SCHEMA)
    .createTable('merchant_accounts', (table) => {
      table.uuid('id').primary();
      table.uuid('organisation_id').notNullable().unique();
      table.string('gateway_account_id').nullable().unique();
      table.smallint('status').notNullable();
      table
        .timestamp('created_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
    });

  await knex.schema.withSchema(SCHEMA).createTable('fee_rules', (table) => {
    table.uuid('id').primary();
    table.uuid('organisation_id').notNullable();
    table.uuid('branch_id').notNullable();
    table.uuid('academic_session_id').notNullable();
    table.uuid('class_id').notNullable();
    table.string('name').notNullable();
    table.bigInteger('amount').notNullable();
    table.smallint('due_day').notNullable();
    table.boolean('is_active').notNullable().defaultTo(true);
    table
      .timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());

    table.index(
      ['organisation_id', 'branch_id', 'academic_session_id', 'class_id'],
      'idx_fee_rules_scope',
    );
  });

  await knex.schema.withSchema(SCHEMA).createTable('invoices', (table) => {
    table.uuid('id').primary();
    table.uuid('organisation_id').notNullable();
    table.uuid('branch_id').notNullable();
    table.uuid('academic_session_id').notNullable();
    table.uuid('student_id').notNullable();
    table
      .uuid('fee_rule_id')
      .nullable()
      .references('id')
      .inTable(`${SCHEMA}.fee_rules`)
      .onDelete('SET NULL');
    table.string('description').notNullable();
    table.date('billing_month').nullable();
    table.bigInteger('amount').notNullable();
    table.date('due_date').notNullable();
    table.timestamp('voided_at', { useTz: true }).nullable();
    table
      .timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());

    table.unique(['organisation_id', 'id'], {
      indexName: 'uq_invoices_org_id_id',
    });
    table.index(['organisation_id', 'student_id'], 'idx_invoices_org_student');
    table.index(
      ['organisation_id', 'branch_id', 'academic_session_id'],
      'idx_invoices_branch_session',
    );
  });

  await knex.schema
    .withSchema(SCHEMA)
    .createTable('payment_orders', (table) => {
      table.uuid('id').primary();
      table
        .uuid('invoice_id')
        .notNullable()
        .references('id')
        .inTable(`${SCHEMA}.invoices`)
        .onDelete('RESTRICT');
      table
        .uuid('merchant_account_id')
        .notNullable()
        .references('id')
        .inTable(`${SCHEMA}.merchant_accounts`)
        .onDelete('RESTRICT');
      table.string('gateway_order_id').nullable().unique();
      table.bigInteger('amount').notNullable();
      table.smallint('status').notNullable();
      table
        .timestamp('created_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
      table.specificType('idempotency_key', 'CHAR(64)').notNullable().unique();

      table.unique(['invoice_id', 'id'], {
        indexName: 'uq_payment_orders_invoice_id_id',
      });
      table.index(['invoice_id'], 'idx_payment_orders_invoice_id');
    });

  await knex.schema.withSchema(SCHEMA).createTable('payments', (table) => {
    table.uuid('id').primary();
    table.uuid('organisation_id').notNullable();
    table.uuid('invoice_id').notNullable();
    table.uuid('payment_order_id').nullable();
    table.string('gateway_payment_id').nullable().unique();
    table.bigInteger('amount').notNullable();
    table.smallint('method').notNullable();
    table.smallint('status').notNullable();
    table.string('reference_number').nullable();
    table.uuid('recorded_by').nullable();
    table.timestamp('paid_at', { useTz: true }).nullable();
    table
      .timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.uuid('idempotency_key').nullable().unique();

    table
      .foreign(['organisation_id', 'invoice_id'], 'fk_payments_org_invoice')
      .references(['organisation_id', 'id'])
      .inTable(`${SCHEMA}.invoices`)
      .onDelete('RESTRICT');
    table
      .foreign(['invoice_id', 'payment_order_id'], 'fk_payments_invoice_order')
      .references(['invoice_id', 'id'])
      .inTable(`${SCHEMA}.payment_orders`)
      .onDelete('RESTRICT');

    table.index(['invoice_id'], 'idx_payments_invoice_id');
    table.index(['payment_order_id'], 'idx_payments_payment_order_id');
    table.index(
      ['organisation_id', 'created_at'],
      'idx_payments_org_created_at',
    );
  });

  await knex.schema.withSchema(SCHEMA).createTable('refunds', (table) => {
    table.uuid('id').primary();
    table
      .uuid('payment_id')
      .notNullable()
      .references('id')
      .inTable(`${SCHEMA}.payments`)
      .onDelete('RESTRICT');
    table.string('gateway_refund_id').nullable().unique();
    table.bigInteger('amount').notNullable();
    table.smallint('method').notNullable();
    table.string('reference_number').nullable();
    table.string('reason').notNullable();
    table.smallint('status').notNullable();
    table.uuid('requested_by').notNullable();
    table.timestamp('refunded_at', { useTz: true }).nullable();
    table
      .timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    table.uuid('idempotency_key').notNullable().unique();

    table.index(['payment_id'], 'idx_refunds_payment_id');
  });

  await knex.schema
    .withSchema(SCHEMA)
    .createTable('payment_transfers', (table) => {
      table.uuid('id').primary();
      table
        .uuid('payment_id')
        .notNullable()
        .references('id')
        .inTable(`${SCHEMA}.payments`)
        .onDelete('RESTRICT');
      table
        .uuid('merchant_account_id')
        .notNullable()
        .references('id')
        .inTable(`${SCHEMA}.merchant_accounts`)
        .onDelete('RESTRICT');
      table.string('gateway_transfer_id').nullable().unique();
      table.bigInteger('amount').notNullable();
      table.smallint('status').notNullable();
      table.smallint('settlement_status').notNullable();
      table.string('gateway_settlement_id').nullable();
      table.timestamp('settled_at', { useTz: true }).nullable();
      table
        .timestamp('created_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());

      table.index(['payment_id'], 'idx_payment_transfers_payment_id');
      table.index(
        ['merchant_account_id', 'settlement_status'],
        'idx_payment_transfers_settlement',
      );
    });

  await knex.schema
    .withSchema(SCHEMA)
    .createTable('webhook_events', (table) => {
      table.string('gateway_event_id').primary();
      table.string('event_type').notNullable();
      table.jsonb('payload').notNullable();
      table
        .timestamp('received_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
      table.timestamp('processed_at', { useTz: true }).nullable();
    });

  await knex.schema
    .withSchema(SCHEMA)
    .createTable('payment_events', (table) => {
      table.uuid('id').primary();
      table.uuid('organisation_id').notNullable();
      table.uuid('entity_id').notNullable();
      table.string('event_type').notNullable();
      table.smallint('event_version').notNullable().defaultTo(1);
      table.jsonb('payload').notNullable();
      table
        .timestamp('created_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
      table.timestamp('published_at', { useTz: true }).nullable();

      table.index(
        ['organisation_id', 'entity_id', 'created_at'],
        'idx_payment_events_replay',
      );
    });

  for (const table of POSITIVE_AMOUNT_TABLES) {
    await knex.raw(
      `ALTER TABLE ${SCHEMA}.${table} ADD CONSTRAINT chk_${table}_amount_positive CHECK (amount > 0)`,
    );
  }

  await knex.raw(
    `ALTER TABLE ${SCHEMA}.invoices ADD CONSTRAINT chk_invoices_recurring_billing_month CHECK (fee_rule_id IS NULL OR billing_month IS NOT NULL)`,
  );
  await knex.raw(
    `ALTER TABLE ${SCHEMA}.payments ADD CONSTRAINT chk_payments_source CHECK ((payment_order_id IS NULL AND idempotency_key IS NOT NULL) OR (payment_order_id IS NOT NULL AND gateway_payment_id IS NOT NULL))`,
  );

  const partialIndexes = [
    `CREATE UNIQUE INDEX uq_fee_rules_active_scope_name ON ${SCHEMA}.fee_rules (organisation_id, branch_id, academic_session_id, class_id, LOWER(name)) WHERE is_active = true`,
    `CREATE UNIQUE INDEX uq_invoices_recurring ON ${SCHEMA}.invoices (student_id, fee_rule_id, billing_month) WHERE fee_rule_id IS NOT NULL`,
    `CREATE UNIQUE INDEX uq_payment_orders_active_invoice ON ${SCHEMA}.payment_orders (invoice_id) WHERE status IN (1, 2)`,
    `CREATE UNIQUE INDEX uq_payments_manual_upi_bank_ref ON ${SCHEMA}.payments (organisation_id, method, reference_number) WHERE payment_order_id IS NULL AND method IN (1, 5) AND reference_number IS NOT NULL`,
    `CREATE INDEX idx_webhook_events_pending ON ${SCHEMA}.webhook_events (received_at) WHERE processed_at IS NULL`,
    `CREATE INDEX idx_payment_events_unpublished ON ${SCHEMA}.payment_events (created_at) WHERE published_at IS NULL`,
    `CREATE UNIQUE INDEX uq_payment_events_reminder_idempotency ON ${SCHEMA}.payment_events (organisation_id, entity_id, (payload->>'idempotency_key')) WHERE event_type = 'payment.reminder.requested' AND (payload->>'idempotency_key') IS NOT NULL`,
  ];

  for (const sql of partialIndexes) {
    await knex.raw(sql);
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('payment_events');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('webhook_events');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('payment_transfers');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('refunds');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('payments');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('payment_orders');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('invoices');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('fee_rules');
  await knex.schema.withSchema(SCHEMA).dropTableIfExists('merchant_accounts');
}
