import '../src/env';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';
import knex, { type Knex } from 'knex';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurePaymentApp } from '../src/bootstrap';
import * as paymentMigration from '../src/db/migrations/20261211120000_create_payments_table';
import { config } from '../src/modules/common/config';
import { Database } from '../src/modules/common/database';
import { newUuidV7 } from '../src/modules/common/id';
import { Permission } from '../src/modules/common/permissions';

const TMP_DB = 'payment_service_test_tmp';

const ORG_A = '10000000-0000-4000-8000-000000000001';
const ORG_B = '10000000-0000-4000-8000-000000000002';
const BRANCH_A1 = '20000000-0000-4000-8000-000000000001';
const BRANCH_A2 = '20000000-0000-4000-8000-000000000002';
const BRANCH_B1 = '20000000-0000-4000-8000-000000000003';
const SESSION_A = '30000000-0000-4000-8000-000000000001';
const CLASS_A = '40000000-0000-4000-8000-000000000001';

const ADMIN_A = '50000000-0000-4000-8000-000000000001';
const MANAGER_A1 = '50000000-0000-4000-8000-000000000002';
const MANAGER_A2 = '50000000-0000-4000-8000-000000000003';
const ADMIN_B = '50000000-0000-4000-8000-000000000004';
const STUDENT_1 = '60000000-0000-4000-8000-000000000001';
const STUDENT_2 = '60000000-0000-4000-8000-000000000002';
const GUARDIAN_1 = '60000000-0000-4000-8000-000000000003';

const ROLE_ORG_ADMIN = '70000000-0000-4000-8000-000000000001';
const ROLE_BRANCH_MGR = '70000000-0000-4000-8000-000000000002';
const ROLE_STUDENT = '70000000-0000-4000-8000-000000000003';
const ROLE_GUARDIAN = '70000000-0000-4000-8000-000000000004';

const getBasePgConfig = () => ({
  host: process.env.DB_HOST || config.DB_HOST,
  port: Number(process.env.DB_PORT || config.DB_PORT),
  user: process.env.DB_USER || config.DB_USER,
  password: process.env.DB_PASSWORD ?? config.DB_PASSWORD,
});

async function createPublicFixtures(db: Knex): Promise<void> {
  await db.raw(`
    CREATE TABLE public.organisations (id UUID PRIMARY KEY, name VARCHAR NOT NULL, status INT NOT NULL DEFAULT 1);
    CREATE TABLE public.branches (id UUID PRIMARY KEY, org_id UUID NOT NULL, branch_name VARCHAR NOT NULL, status INT NOT NULL DEFAULT 1);
    CREATE TABLE public.academic_sessions_table (id UUID PRIMARY KEY, org_id UUID NOT NULL, session_name VARCHAR NOT NULL, status INT NOT NULL DEFAULT 1);
    CREATE TABLE public.classes (id UUID PRIMARY KEY, org_id UUID NOT NULL, class_name VARCHAR NOT NULL, status INT NOT NULL DEFAULT 1);
    CREATE TABLE public.users_table (id UUID PRIMARY KEY, first_name VARCHAR, middle_name VARCHAR, last_name VARCHAR, email_id TEXT);
    CREATE TABLE public.roles_table (id UUID PRIMARY KEY, role_name VARCHAR NOT NULL, role_type INT NOT NULL);
    CREATE TABLE public.permissions_table (id UUID PRIMARY KEY, permission VARCHAR NOT NULL UNIQUE);
    CREATE TABLE public.role_permissions_table (id UUID PRIMARY KEY, role_id UUID NOT NULL, permission_id UUID NOT NULL);
    CREATE TABLE public.user_roles_table (id UUID PRIMARY KEY, user_id UUID NOT NULL, role_id UUID NOT NULL, org_id UUID, branch_id UUID, is_active BOOLEAN NOT NULL DEFAULT true, is_deleted BOOLEAN NOT NULL DEFAULT false);
    CREATE TABLE public.organisation_student_table (id UUID PRIMARY KEY, academic_session_id UUID NOT NULL, org_id UUID NOT NULL, branch_id UUID NOT NULL, user_id UUID NOT NULL, class_id UUID NOT NULL, batch_id UUID, status INT NOT NULL DEFAULT 1);
    CREATE TABLE public.student_guardian_table (id UUID PRIMARY KEY, student_user_id UUID NOT NULL, guardian_user_id UUID NOT NULL);
  `);

  await db('public.organisations').insert([
    { id: ORG_A, name: 'Cedar Grove School', status: 1 },
    { id: ORG_B, name: 'Summit Coaching', status: 1 },
  ]);
  await db('public.branches').insert([
    { id: BRANCH_A1, org_id: ORG_A, branch_name: 'North', status: 1 },
    { id: BRANCH_A2, org_id: ORG_A, branch_name: 'South', status: 1 },
    { id: BRANCH_B1, org_id: ORG_B, branch_name: 'Central', status: 1 },
  ]);
  await db('public.academic_sessions_table').insert({
    id: SESSION_A,
    org_id: ORG_A,
    session_name: '2026-27',
    status: 1,
  });
  await db('public.classes').insert({
    id: CLASS_A,
    org_id: ORG_A,
    class_name: 'Grade 10',
    status: 1,
  });
  await db('public.users_table').insert([
    { id: ADMIN_A, first_name: 'Admin', last_name: 'A', email_id: 'a@a.test' },
    {
      id: MANAGER_A1,
      first_name: 'Mgr',
      last_name: 'A1',
      email_id: 'm1@a.test',
    },
    {
      id: MANAGER_A2,
      first_name: 'Mgr',
      last_name: 'A2',
      email_id: 'm2@a.test',
    },
    { id: ADMIN_B, first_name: 'Admin', last_name: 'B', email_id: 'b@b.test' },
    {
      id: STUDENT_1,
      first_name: 'Student',
      last_name: 'One',
      email_id: 's1@a.test',
    },
    {
      id: STUDENT_2,
      first_name: 'Student',
      last_name: 'Two',
      email_id: 's2@a.test',
    },
    {
      id: GUARDIAN_1,
      first_name: 'Guardian',
      last_name: 'One',
      email_id: 'g1@a.test',
    },
  ]);
  await db('public.roles_table').insert([
    { id: ROLE_ORG_ADMIN, role_name: 'org_admin', role_type: 2 },
    { id: ROLE_BRANCH_MGR, role_name: 'branch_manager', role_type: 3 },
    { id: ROLE_STUDENT, role_name: 'student', role_type: 3 },
    { id: ROLE_GUARDIAN, role_name: 'guardian', role_type: 3 },
  ]);

  const perms = Object.values(Permission).map((p) => ({
    id: newUuidV7(),
    permission: p,
  }));
  await db('public.permissions_table').insert(perms);

  const staffPerms = perms.map((p) => ({
    id: newUuidV7(),
    role_id: ROLE_ORG_ADMIN,
    permission_id: p.id,
  }));
  const mgrPerms = perms.map((p) => ({
    id: newUuidV7(),
    role_id: ROLE_BRANCH_MGR,
    permission_id: p.id,
  }));
  const payerPermNames = new Set([
    Permission.PAYMENT_INVOICE_READ,
    Permission.PAYMENT_TRANSACTION_READ,
  ]);
  const studentPerms = perms
    .filter((p) => payerPermNames.has(p.permission))
    .map((p) => ({
      id: newUuidV7(),
      role_id: ROLE_STUDENT,
      permission_id: p.id,
    }));
  const guardianPerms = perms
    .filter((p) => payerPermNames.has(p.permission))
    .map((p) => ({
      id: newUuidV7(),
      role_id: ROLE_GUARDIAN,
      permission_id: p.id,
    }));

  await db('public.role_permissions_table').insert([
    ...staffPerms,
    ...mgrPerms,
    ...studentPerms,
    ...guardianPerms,
  ]);

  await db('public.user_roles_table').insert([
    {
      id: newUuidV7(),
      user_id: ADMIN_A,
      role_id: ROLE_ORG_ADMIN,
      org_id: ORG_A,
      branch_id: null,
    },
    {
      id: newUuidV7(),
      user_id: MANAGER_A1,
      role_id: ROLE_BRANCH_MGR,
      org_id: ORG_A,
      branch_id: BRANCH_A1,
    },
    {
      id: newUuidV7(),
      user_id: MANAGER_A2,
      role_id: ROLE_BRANCH_MGR,
      org_id: ORG_A,
      branch_id: BRANCH_A2,
    },
    {
      id: newUuidV7(),
      user_id: ADMIN_B,
      role_id: ROLE_ORG_ADMIN,
      org_id: ORG_B,
      branch_id: null,
    },
    {
      id: newUuidV7(),
      user_id: STUDENT_1,
      role_id: ROLE_STUDENT,
      org_id: ORG_A,
      branch_id: BRANCH_A1,
    },
    {
      id: newUuidV7(),
      user_id: STUDENT_2,
      role_id: ROLE_STUDENT,
      org_id: ORG_A,
      branch_id: BRANCH_A1,
    },
    {
      id: newUuidV7(),
      user_id: GUARDIAN_1,
      role_id: ROLE_GUARDIAN,
      org_id: ORG_A,
      branch_id: null,
    },
  ]);

  await db('public.organisation_student_table').insert([
    {
      id: newUuidV7(),
      academic_session_id: SESSION_A,
      org_id: ORG_A,
      branch_id: BRANCH_A1,
      user_id: STUDENT_1,
      class_id: CLASS_A,
      status: 1,
    },
    {
      id: newUuidV7(),
      academic_session_id: SESSION_A,
      org_id: ORG_A,
      branch_id: BRANCH_A1,
      user_id: STUDENT_2,
      class_id: CLASS_A,
      status: 0, // Historical inactive enrolment still queryable!
    },
  ]);

  await db('public.student_guardian_table').insert({
    id: newUuidV7(),
    student_user_id: STUDENT_1,
    guardian_user_id: GUARDIAN_1,
  });
}

describe('PaymentService (Real PostgreSQL Concurrency & Security)', () => {
  const originalSecret = config.JWT_SECRET;
  let testKnex: Knex;
  let app: NestExpressApplication;
  const httpServer = (): Parameters<typeof request>[0] => app.getHttpServer();

  function tokenFor(uid: string, roles: string[]): string {
    return jwt.sign({ uid, roles }, config.JWT_SECRET as string, {
      expiresIn: '1h',
      algorithm: 'HS256',
    });
  }

  beforeAll(async () => {
    (config as { JWT_SECRET?: string }).JWT_SECRET = 'pg-integration-secret';

    const admin = new Client({ ...getBasePgConfig(), database: 'postgres' });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${TMP_DB}`);
    await admin.query(`CREATE DATABASE ${TMP_DB}`);
    await admin.end();

    // Small pool (max: 2) to test pool starvation resistance under concurrency!
    testKnex = knex({
      client: 'pg',
      connection: { ...getBasePgConfig(), database: TMP_DB },
      pool: { min: 0, max: 2, idleTimeoutMillis: 30000 },
    });

    await createPublicFixtures(testKnex);
    await paymentMigration.up(testKnex);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(Database)
      .useValue({
        knex: testKnex,
        ping: async () => {
          await testKnex.raw('SELECT 1');
        },
        onModuleDestroy: async () => undefined,
      })
      .compile();

    app = configurePaymentApp(
      moduleRef.createNestApplication<NestExpressApplication>(),
    );
    await app.init();
  }, 30000);

  afterAll(async () => {
    (config as { JWT_SECRET?: string }).JWT_SECRET = originalSecret;
    if (app) await app.close();
    if (testKnex) await testKnex.destroy();
    const cleanup = new Client({ ...getBasePgConfig(), database: 'postgres' });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${TMP_DB}`);
    await cleanup.end();
  }, 15000);

  it('enforces org/branch isolation, student/guardian access, and prevents unauthorized idempotent retries', async () => {
    const adminAToken = tokenFor(ADMIN_A, ['org_admin']);
    const mgrA2Token = tokenFor(MANAGER_A2, ['branch_manager']);
    const adminBToken = tokenFor(ADMIN_B, ['org_admin']);
    const student1Token = tokenFor(STUDENT_1, ['student']);
    const guardian1Token = tokenFor(GUARDIAN_1, ['guardian']);

    const invRes = await request(httpServer())
      .post('/api/payments/invoices')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        student_id: STUDENT_1,
        branch_id: BRANCH_A1,
        academic_session_id: SESSION_A,
        description: 'Tuition Q1',
        amount: 100000,
        due_date: '2027-01-15',
      })
      .expect(201);
    const invoiceId = invRes.body.id as string;

    // Student 1 & Guardian 1 can read Student 1's invoice
    await request(httpServer())
      .get(`/api/payments/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${student1Token}`)
      .expect(200);
    await request(httpServer())
      .get(`/api/payments/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${guardian1Token}`)
      .expect(200);

    // Guardian 1 cannot query Student 2's invoices
    await request(httpServer())
      .get(`/api/payments/invoices?student_id=${STUDENT_2}`)
      .set('Authorization', `Bearer ${guardian1Token}`)
      .expect(403);

    // Branch A2 manager cannot read/pay Branch A1 invoice
    await request(httpServer())
      .get(`/api/payments/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${mgrA2Token}`)
      .expect(403);

    // Org B admin cannot read Org A invoice (404)
    await request(httpServer())
      .get(`/api/payments/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .expect(404);

    // Record manual payment by Org A admin
    const idemKey = newUuidV7();
    await request(httpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        invoice_id: invoiceId,
        method: 2,
        amount: 100000,
        paid_at: '2026-12-10T10:00:00Z',
      })
      .expect(201);

    // Unauthorized branch A2 manager retrying with same Idempotency-Key gets 403 (not original result!)
    await request(httpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${mgrA2Token}`)
      .set('Idempotency-Key', idemKey)
      .send({
        invoice_id: invoiceId,
        method: 2,
        amount: 100000,
        paid_at: '2026-12-10T10:00:00Z',
      })
      .expect(403);
  });

  it('handles concurrent identical manual payments, concurrent different payments, and duplicate references', async () => {
    const adminAToken = tokenFor(ADMIN_A, ['org_admin']);

    const inv1 = (
      await request(httpServer())
        .post('/api/payments/invoices')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          student_id: STUDENT_1,
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          description: 'Concurrent Test 1',
          amount: 150000,
          due_date: '2027-01-15',
        })
        .expect(201)
    ).body.id as string;

    // 1. Concurrent identical manual payments with same Idempotency-Key
    const sameKey = newUuidV7();
    const [r1, r2] = await Promise.all([
      request(httpServer())
        .post('/api/payments/transactions/manual')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Idempotency-Key', sameKey)
        .send({
          invoice_id: inv1,
          method: 1,
          amount: 150000,
          reference_number: 'UTR-CONCURRENT-1',
          paid_at: '2026-12-10T10:00:00Z',
        }),
      request(httpServer())
        .post('/api/payments/transactions/manual')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Idempotency-Key', sameKey)
        .send({
          invoice_id: inv1,
          method: 1,
          amount: 150000,
          reference_number: 'UTR-CONCURRENT-1',
          paid_at: '2026-12-10T10:00:00Z',
        }),
    ]);

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r1.body.id).toBe(r2.body.id);

    // 2. Concurrent different payments against same unpaid invoice -> 1 wins, 1 gets 409
    const inv2 = (
      await request(httpServer())
        .post('/api/payments/invoices')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          student_id: STUDENT_1,
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          description: 'Concurrent Test 2',
          amount: 150000,
          due_date: '2027-01-15',
        })
        .expect(201)
    ).body.id as string;

    const [d1, d2] = await Promise.all([
      request(httpServer())
        .post('/api/payments/transactions/manual')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Idempotency-Key', newUuidV7())
        .send({
          invoice_id: inv2,
          method: 2,
          amount: 150000,
          paid_at: '2026-12-10T10:00:00Z',
        }),
      request(httpServer())
        .post('/api/payments/transactions/manual')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Idempotency-Key', newUuidV7())
        .send({
          invoice_id: inv2,
          method: 2,
          amount: 150000,
          paid_at: '2026-12-10T10:00:00Z',
        }),
    ]);
    expect([d1.status, d2.status].sort()).toEqual([201, 409]);

    // 3. Duplicate UPI reference across different invoices -> 409
    const inv3 = (
      await request(httpServer())
        .post('/api/payments/invoices')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          student_id: STUDENT_1,
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          description: 'Duplicate Ref Test',
          amount: 150000,
          due_date: '2027-01-15',
        })
        .expect(201)
    ).body.id as string;

    await request(httpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('Idempotency-Key', newUuidV7())
      .send({
        invoice_id: inv3,
        method: 1,
        amount: 150000,
        reference_number: 'UTR-CONCURRENT-1',
        paid_at: '2026-12-10T10:00:00Z',
      })
      .expect(409);
  });

  it('prevents concurrent duplicate fee-rule creation and concurrent payment vs void', async () => {
    const adminAToken = tokenFor(ADMIN_A, ['org_admin']);

    // Concurrent duplicate fee rules (case-insensitive)
    const [f1, f2] = await Promise.all([
      request(httpServer())
        .post('/api/payments/fee-rules')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          class_id: CLASS_A,
          name: 'Lab Fee',
          amount: 50000,
          due_day: 10,
        }),
      request(httpServer())
        .post('/api/payments/fee-rules')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          class_id: CLASS_A,
          name: 'lab fee',
          amount: 50000,
          due_day: 10,
        }),
    ]);
    expect([f1.status, f2.status].sort()).toEqual([201, 409]);

    // Concurrent manual payment vs void
    const invId = (
      await request(httpServer())
        .post('/api/payments/invoices')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          student_id: STUDENT_1,
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          description: 'Pay vs Void',
          amount: 60000,
          due_date: '2027-01-15',
        })
        .expect(201)
    ).body.id as string;

    const [payRes, voidRes] = await Promise.all([
      request(httpServer())
        .post('/api/payments/transactions/manual')
        .set('Authorization', `Bearer ${adminAToken}`)
        .set('Idempotency-Key', newUuidV7())
        .send({
          invoice_id: invId,
          method: 2,
          amount: 60000,
          paid_at: '2026-12-10T10:00:00Z',
        }),
      request(httpServer())
        .post(`/api/payments/invoices/${invId}/void`)
        .set('Authorization', `Bearer ${adminAToken}`),
    ]);

    expect([payRes.status, voidRes.status].sort()).toEqual(
      [200, 409].includes(voidRes.status) && payRes.status === 409
        ? [200, 409]
        : [201, 409],
    );
  });

  it('rolls back payment if outbox insert fails and handles concurrent reminders exceeding pool max', async () => {
    const adminAToken = tokenFor(ADMIN_A, ['org_admin']);

    // Outbox failure rollback test using a temporary trigger that raises an error on a specific entity_id
    const invRollback = (
      await request(httpServer())
        .post('/api/payments/invoices')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          student_id: STUDENT_1,
          branch_id: BRANCH_A1,
          academic_session_id: SESSION_A,
          description: 'Rollback Test',
          amount: 70000,
          due_date: '2027-01-15',
        })
        .expect(201)
    ).body.id as string;

    await testKnex.raw(`
      CREATE OR REPLACE FUNCTION payment.fail_test_outbox() RETURNS trigger AS $$
      BEGIN
        IF (NEW.payload->>'invoice_id') = '${invRollback}' THEN
          RAISE EXCEPTION 'simulated outbox failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_fail_test_outbox BEFORE INSERT ON payment.payment_events
      FOR EACH ROW EXECUTE FUNCTION payment.fail_test_outbox();
    `);

    await request(httpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('Idempotency-Key', newUuidV7())
      .send({
        invoice_id: invRollback,
        method: 2,
        amount: 70000,
        paid_at: '2026-12-10T10:00:00Z',
      })
      .expect(500);

    await testKnex.raw(`
      DROP TRIGGER trg_fail_test_outbox ON payment.payment_events;
      DROP FUNCTION payment.fail_test_outbox();
    `);

    const orphanPayments = await testKnex('payment.payments')
      .where({ invoice_id: invRollback })
      .count('* as c')
      .first();
    expect(Number(orphanPayments?.c)).toBe(0);

    // Concurrent reminder requests exceeding pool max (pool max = 2, 5 concurrent requests)
    const reminderResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(httpServer())
          .post(`/api/payments/invoices/${invRollback}/reminders`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .set('Idempotency-Key', newUuidV7()),
      ),
    );
    const statuses = reminderResults.map((r) => r.status);
    expect(statuses.filter((s) => s === 202)).toHaveLength(1);
    expect(statuses.filter((s) => s === 429)).toHaveLength(4);
  });

  it('verifies invoice summary consistency, historical class filtering, and EXPLAIN ANALYZE', async () => {
    const adminAToken = tokenFor(ADMIN_A, ['org_admin']);

    // Historical inactive student (STUDENT_2 has status=0 in organisation_student_table)
    const listRes = await request(httpServer())
      .get(
        `/api/payments/invoices?class_id=${CLASS_A}&academic_session_id=${SESSION_A}`,
      )
      .set('Authorization', `Bearer ${adminAToken}`)
      .expect(200);

    expect(listRes.body.summary.invoice_count).toBeGreaterThanOrEqual(4);
    expect(
      listRes.body.summary.paid_count + listRes.body.summary.unpaid_count,
    ).toBe(listRes.body.summary.invoice_count);

    // Run EXPLAIN ANALYZE on scoped CTE invoice query
    const explain = await testKnex.raw<{
      rows: Array<{ 'QUERY PLAN': string }>;
    }>(
      `EXPLAIN ANALYZE
       WITH scoped AS (
         SELECT i.id, i.amount, i.due_date, i.voided_at
         FROM payment.invoices i
         WHERE i.organisation_id = ? AND i.voided_at IS NULL
       ),
       cap AS (
         SELECT p.invoice_id, SUM(p.amount) AS captured_amount
         FROM payment.payments p
         WHERE p.organisation_id = ? AND p.status = 3 AND p.invoice_id IN (SELECT id FROM scoped)
         GROUP BY p.invoice_id
       )
       SELECT s.id, COALESCE(cap.captured_amount, 0) AS captured_amount
       FROM scoped s
       LEFT JOIN cap ON cap.invoice_id = s.id
       ORDER BY s.due_date DESC, s.id DESC
       LIMIT 25`,
      [ORG_A, ORG_A],
    );
    expect(explain.rows.length).toBeGreaterThan(0);
  });
});
