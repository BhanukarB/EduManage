import type { Knex } from 'knex';

// Least-privileged runtime role is provisioned separately from migrations.
// Local test databases need not provision payment_runtime.
const PAYMENT_TABLES = [
  'merchant_accounts',
  'fee_rules',
  'invoices',
  'payment_orders',
  'payments',
  'refunds',
  'payment_transfers',
  'webhook_events',
  'payment_events',
] as const;

const PUBLIC_READ_TABLES = [
  'users_table',
  'roles_table',
  'permissions_table',
  'role_permissions_table',
  'user_roles_table',
  'branches',
  'organisations',
  'academic_sessions_table',
  'classes',
  'organisation_student_table',
  'student_guardian_table',
] as const;

export async function up(knex: Knex): Promise<void> {
  const paymentList = PAYMENT_TABLES.map((t) => `'${t}'`).join(', ');
  const publicList = PUBLIC_READ_TABLES.map((t) => `'${t}'`).join(', ');

  await knex.raw(`
    DO $$
    DECLARE
      t text;
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'payment_runtime') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA payment TO payment_runtime';
        EXECUTE 'GRANT USAGE ON SCHEMA public TO payment_runtime';
        FOREACH t IN ARRAY ARRAY[${paymentList}]
        LOOP
          EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON payment.%I TO payment_runtime', t);
        END LOOP;
        FOREACH t IN ARRAY ARRAY[${publicList}]
        LOOP
          EXECUTE format('GRANT SELECT ON public.%I TO payment_runtime', t);
        END LOOP;
      END IF;
    END $$;
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'payment_runtime') THEN
        REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA payment FROM payment_runtime;
        REVOKE USAGE ON SCHEMA payment FROM payment_runtime;
        REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM payment_runtime;
      END IF;
    END $$;
  `);
}
