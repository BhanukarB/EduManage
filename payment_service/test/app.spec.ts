import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurePaymentApp } from '../src/bootstrap';
import { config } from '../src/modules/common/config';
import { Database } from '../src/modules/common/database';
import { RbacRepository } from '../src/modules/common/rbac.repository';
import { FeeRulesRepository } from '../src/modules/fee-rules/fee-rules.repository';
import { InvoicesRepository } from '../src/modules/invoices/invoices.repository';
import { RemindersService } from '../src/modules/invoices/reminders.service';
import { TransactionsRepository } from '../src/modules/transactions/transactions.repository';
import { TransactionsService } from '../src/modules/transactions/transactions.service';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const BRANCH_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const CLASS_ID = '44444444-4444-4444-8444-444444444444';
const STAFF_ID = '55555555-5555-4555-8555-555555555555';
const STUDENT_ID = '66666666-6666-4666-8666-666666666666';
const RULE_ID = '77777777-7777-4777-8777-777777777777';
const INVOICE_ID = '88888888-8888-4888-8888-888888888888';
const PAYMENT_ID = '99999999-9999-4999-8999-999999999999';
const ROLE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const IDEMPOTENCY_KEY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('PaymentService (Phase 1 & Phase 2)', () => {
  const originalSecret = config.JWT_SECRET;

  const mockDb = {
    ping: jest.fn<Promise<void>, []>(),
    onModuleDestroy: jest.fn<Promise<void>, []>(),
    knex: {},
  };

  const mockRbac = {
    getActiveAssignments: jest.fn(),
    getRolePermissionNames: jest.fn(),
    branchBelongsToOrg: jest.fn(),
    sessionBelongsToOrg: jest.fn(),
    classBelongsToOrg: jest.fn(),
    isStudentInScope: jest.fn(),
    getGuardianStudentIds: jest.fn(),
    getStudentNames: jest.fn(),
    getOrganisationName: jest.fn(),
    getReminderRecipients: jest.fn(),
  };

  const mockFeeRulesRepo = {
    findActiveDuplicate: jest.fn(),
    create: jest.fn(),
    findById: jest.fn(),
    list: jest.fn(),
    update: jest.fn(),
    deactivate: jest.fn(),
  };

  const mockInvoicesRepo = {
    create: jest.fn(),
    findLatestBillingMonth: jest.fn(),
    listPagedWithSummary: jest.fn(),
    findByIdWithTotals: jest.fn(),
    findInvoicePayments: jest.fn(),
    voidInvoice: jest.fn(),
  };

  const mockTransactionsRepo = {
    list: jest.fn(),
    findById: jest.fn(),
    findRefundsForPayment: jest.fn(),
  };

  const mockRemindersService = {
    queueReminder: jest.fn(),
  };

  function signToken(uid: string): string {
    return jwt.sign({ uid }, config.JWT_SECRET as string, { expiresIn: '1h' });
  }

  function setupStaffAuth(): void {
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'org_admin',
        roleType: 2,
        orgId: ORG_ID,
        branchId: null,
      },
    ]);
    mockRbac.getRolePermissionNames.mockResolvedValue([]);
  }

  function setupStudentAuth(): void {
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'student',
        roleType: 3,
        orgId: ORG_ID,
        branchId: BRANCH_ID,
      },
    ]);
    mockRbac.getRolePermissionNames.mockResolvedValue([]);
    mockRbac.branchBelongsToOrg.mockResolvedValue(true);
  }

  beforeAll(() => {
    (config as { JWT_SECRET?: string }).JWT_SECRET = 'test-payment-secret';
  });

  afterAll(() => {
    (config as { JWT_SECRET?: string }).JWT_SECRET = originalSecret;
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function buildTestApp() {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(Database)
      .useValue(mockDb)
      .overrideProvider(RbacRepository)
      .useValue(mockRbac)
      .overrideProvider(FeeRulesRepository)
      .useValue(mockFeeRulesRepo)
      .overrideProvider(InvoicesRepository)
      .useValue(mockInvoicesRepo)
      .overrideProvider(TransactionsRepository)
      .useValue(mockTransactionsRepo)
      .overrideProvider(RemindersService)
      .useValue(mockRemindersService)
      .compile();

    const app = configurePaymentApp(moduleRef.createNestApplication());
    await app.init();
    return app;
  }

  it('GET /health returns 200 ok and 503 when DB fails', async () => {
    const app = await buildTestApp();
    mockDb.ping.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });

    mockDb.ping.mockRejectedValueOnce(new ServiceUnavailableException('down'));
    await request(app.getHttpServer()).get('/health').expect(503);
    await app.close();
  });

  it('rejects unauthenticated requests and non-staff fee-rule writes', async () => {
    const app = await buildTestApp();

    await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .expect(401);

    setupStudentAuth();
    await request(app.getHttpServer())
      .post('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${signToken(STUDENT_ID)}`)
      .send({
        branch_id: BRANCH_ID,
        academic_session_id: SESSION_ID,
        class_id: CLASS_ID,
        name: 'Monthly tuition fee',
        amount: 200000,
        due_day: 10,
      })
      .expect(403);

    await app.close();
  });

  it('supports Phase 1 fee-rules CRUD endpoints', async () => {
    setupStaffAuth();
    mockRbac.branchBelongsToOrg.mockResolvedValue(true);
    mockRbac.sessionBelongsToOrg.mockResolvedValue(true);
    mockRbac.classBelongsToOrg.mockResolvedValue(true);
    mockFeeRulesRepo.findActiveDuplicate.mockResolvedValue(undefined);
    mockFeeRulesRepo.create.mockResolvedValue({
      id: RULE_ID,
      organisation_id: ORG_ID,
      branch_id: BRANCH_ID,
      academic_session_id: SESSION_ID,
      class_id: CLASS_ID,
      name: 'Monthly tuition fee',
      amount: '200000',
      due_day: 10,
      is_active: true,
      created_at: new Date(),
    });
    mockFeeRulesRepo.list.mockResolvedValue({
      items: [
        {
          id: RULE_ID,
          organisation_id: ORG_ID,
          branch_id: BRANCH_ID,
          academic_session_id: SESSION_ID,
          class_id: CLASS_ID,
          name: 'Monthly tuition fee',
          amount: '200000',
          due_day: 10,
          is_active: true,
          created_at: new Date(),
        },
      ],
      total: 1,
    });
    mockFeeRulesRepo.findById.mockResolvedValue({
      id: RULE_ID,
      organisation_id: ORG_ID,
      branch_id: BRANCH_ID,
      academic_session_id: SESSION_ID,
      class_id: CLASS_ID,
      name: 'Monthly tuition fee',
      amount: '200000',
      due_day: 10,
      is_active: true,
      created_at: new Date(),
    });
    mockFeeRulesRepo.update.mockResolvedValue({
      id: RULE_ID,
      organisation_id: ORG_ID,
      branch_id: BRANCH_ID,
      academic_session_id: SESSION_ID,
      class_id: CLASS_ID,
      name: 'Monthly tuition fee',
      amount: '220000',
      due_day: 12,
      is_active: true,
      created_at: new Date(),
    });
    mockFeeRulesRepo.deactivate.mockResolvedValue(true);

    const app = await buildTestApp();
    const token = signToken(STAFF_ID);

    const createRes = await request(app.getHttpServer())
      .post('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branch_id: BRANCH_ID,
        academic_session_id: SESSION_ID,
        class_id: CLASS_ID,
        batch_id: null,
        name: 'Monthly tuition fee',
        amount: 200000,
        due_day: 10,
      })
      .expect(201);
    expect(createRes.body.amount).toBe(200000);

    const listRes = await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.total).toBe(1);

    const patchRes = await request(app.getHttpServer())
      .patch(`/api/payments/fee-rules/${RULE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: 220000, due_day: 12 })
      .expect(200);
    expect(patchRes.body.amount).toBe(220000);

    await request(app.getHttpServer())
      .delete(`/api/payments/fee-rules/${RULE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    await app.close();
  });

  it('supports Phase 1 invoices endpoints (create, list, detail, void)', async () => {
    setupStaffAuth();
    mockRbac.branchBelongsToOrg.mockResolvedValue(true);
    mockRbac.sessionBelongsToOrg.mockResolvedValue(true);
    mockRbac.isStudentInScope.mockResolvedValue(true);
    mockRbac.getStudentNames.mockResolvedValue(
      new Map([[STUDENT_ID, 'Example Student']]),
    );

    mockInvoicesRepo.create.mockResolvedValue({
      id: INVOICE_ID,
      organisation_id: ORG_ID,
      branch_id: BRANCH_ID,
      academic_session_id: SESSION_ID,
      student_id: STUDENT_ID,
      fee_rule_id: null,
      description: 'Exam fee',
      billing_month: null,
      amount: '50000',
      due_date: '2027-01-10',
      voided_at: null,
      created_at: new Date(),
    });
    mockInvoicesRepo.findLatestBillingMonth.mockResolvedValue('2027-01-01');
    mockInvoicesRepo.listPagedWithSummary.mockResolvedValue({
      items: [
        {
          id: INVOICE_ID,
          organisation_id: ORG_ID,
          branch_id: BRANCH_ID,
          academic_session_id: SESSION_ID,
          student_id: STUDENT_ID,
          fee_rule_id: RULE_ID,
          description: 'Monthly tuition fee',
          billing_month: '2027-01-01',
          amount: '200000',
          due_date: '2027-01-10',
          voided_at: null,
          created_at: new Date(),
          captured_amount: '200000',
          refunded_amount: '0',
        },
      ],
      total: 1,
      summary: {
        invoice_count: '1',
        paid_count: '1',
        unpaid_count: '0',
        overdue_count: '0',
        billed_amount: '200000',
        net_paid: '200000',
        outstanding_amount: '0',
      },
    });
    mockInvoicesRepo.findByIdWithTotals.mockResolvedValue({
      id: INVOICE_ID,
      organisation_id: ORG_ID,
      branch_id: BRANCH_ID,
      academic_session_id: SESSION_ID,
      student_id: STUDENT_ID,
      fee_rule_id: RULE_ID,
      description: 'Monthly tuition fee',
      billing_month: '2027-01-01',
      amount: '200000',
      due_date: '2027-01-10',
      voided_at: null,
      created_at: new Date(),
      captured_amount: '200000',
      refunded_amount: '0',
    });
    mockInvoicesRepo.findInvoicePayments.mockResolvedValue([
      {
        id: PAYMENT_ID,
        amount: '200000',
        method: 2,
        status: 3,
        paid_at: new Date('2027-01-09T05:00:00.000Z'),
        recorded_by: STAFF_ID,
        gateway_payment_id: null,
        refunded_amount: '0',
      },
    ]);
    mockInvoicesRepo.voidInvoice.mockResolvedValue({
      outcome: 'voided',
      voidedAt: new Date('2027-01-09T05:30:00.000Z'),
    });

    const app = await buildTestApp();
    const token = signToken(STAFF_ID);

    const createRes = await request(app.getHttpServer())
      .post('/api/payments/invoices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        student_id: STUDENT_ID,
        branch_id: BRANCH_ID,
        academic_session_id: SESSION_ID,
        description: 'Exam fee',
        amount: 50000,
        due_date: '2027-01-10',
      })
      .expect(201);
    expect(createRes.body.status).toBe('UNPAID');

    await request(app.getHttpServer())
      .get('/api/payments/invoices?latest=true')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const listRes = await request(app.getHttpServer())
      .get(
        `/api/payments/invoices?fee_rule_id=${RULE_ID}&latest=true&status=PAID`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.billing_month).toBe('2027-01-01');
    expect(listRes.body.summary.paid_count).toBe(1);
    expect(listRes.body.items[0].student_name).toBe('Example Student');

    const detailRes = await request(app.getHttpServer())
      .get(`/api/payments/invoices/${INVOICE_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(detailRes.body.payments[0].recorded_by).toBe(STAFF_ID);

    const voidRes = await request(app.getHttpServer())
      .post(`/api/payments/invoices/${INVOICE_ID}/void`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(voidRes.body.status).toBe('VOID');

    await app.close();
  });

  it('supports Phase 2 transactions, PDF receipts, and 202 reminders', async () => {
    setupStaffAuth();
    mockRbac.getOrganisationName.mockResolvedValue('Cedar Grove School');
    mockRbac.getStudentNames.mockResolvedValue(
      new Map([[STUDENT_ID, 'Example Student']]),
    );
    mockTransactionsRepo.list.mockResolvedValue({
      items: [
        {
          id: PAYMENT_ID,
          organisation_id: ORG_ID,
          invoice_id: INVOICE_ID,
          payment_order_id: null,
          gateway_payment_id: null,
          amount: '200000',
          method: 1,
          status: 3,
          reference_number: '638912345678',
          recorded_by: STAFF_ID,
          paid_at: new Date('2027-01-09T05:00:00.000Z'),
          created_at: new Date('2027-01-09T05:00:00.000Z'),
          idempotency_key: IDEMPOTENCY_KEY,
          student_id: STUDENT_ID,
          branch_id: BRANCH_ID,
          description: 'Monthly tuition fee',
          billing_month: '2027-01-01',
          refunded_amount: '0',
        },
      ],
      total: 1,
    });
    mockTransactionsRepo.findById.mockResolvedValue({
      id: PAYMENT_ID,
      organisation_id: ORG_ID,
      invoice_id: INVOICE_ID,
      payment_order_id: null,
      gateway_payment_id: null,
      amount: '200000',
      method: 1,
      status: 3,
      reference_number: '638912345678',
      recorded_by: STAFF_ID,
      paid_at: new Date('2027-01-09T05:00:00.000Z'),
      created_at: new Date('2027-01-09T05:00:00.000Z'),
      idempotency_key: IDEMPOTENCY_KEY,
      student_id: STUDENT_ID,
      branch_id: BRANCH_ID,
      description: 'Monthly tuition fee',
      billing_month: '2027-01-01',
      refunded_amount: '0',
    });
    mockTransactionsRepo.findRefundsForPayment.mockResolvedValue([]);
    mockRemindersService.queueReminder.mockResolvedValue({
      reminder_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      invoice_id: INVOICE_ID,
      status: 'QUEUED',
      channels: ['IN_APP', 'EMAIL'],
    });

    const app = await buildTestApp();
    const token = signToken(STAFF_ID);

    // Missing Idempotency-Key returns 400
    await request(app.getHttpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${token}`)
      .send({
        invoice_id: INVOICE_ID,
        method: 2,
        amount: 200000,
        paid_at: '2027-01-09T10:30:00+05:30',
      })
      .expect(400);

    // Missing reference_number for UPI returns 400
    const txService = app.get(TransactionsService);
    const spyManual = jest.spyOn(txService, 'recordManualPayment');
    await request(app.getHttpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', IDEMPOTENCY_KEY)
      .send({
        invoice_id: INVOICE_ID,
        method: 1,
        amount: 200000,
        paid_at: '2027-01-09T10:30:00+05:30',
      })
      .expect(400);
    expect(spyManual).toHaveBeenCalledTimes(1);

    const listRes = await request(app.getHttpServer())
      .get(`/api/payments/transactions?student_id=${STUDENT_ID}&status=SUCCESS`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.items[0].status).toBe('SUCCESS');

    const detailRes = await request(app.getHttpServer())
      .get(`/api/payments/transactions/${PAYMENT_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(detailRes.body.source).toBe('MANUAL');

    const receiptRes = await request(app.getHttpServer())
      .get(`/api/payments/transactions/${PAYMENT_ID}/receipt`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(receiptRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(receiptRes.body).subarray(0, 4).toString()).toBe('%PDF');

    const reminderRes = await request(app.getHttpServer())
      .post(`/api/payments/invoices/${INVOICE_ID}/reminders`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', IDEMPOTENCY_KEY)
      .expect(202);
    expect(reminderRes.body.status).toBe('QUEUED');

    await app.close();
  });
});
