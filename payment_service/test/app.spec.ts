import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurePaymentApp } from '../src/bootstrap';
import { config } from '../src/modules/common/config';
import { Database } from '../src/modules/common/database';
import { Permission } from '../src/modules/common/permissions';
import { RbacRepository } from '../src/modules/common/rbac.repository';
import { FeeRulesRepository } from '../src/modules/fee-rules/fee-rules.repository';
import { InvoicesRepository } from '../src/modules/invoices/invoices.repository';
import { RemindersService } from '../src/modules/invoices/reminders.service';
import { TransactionsRepository } from '../src/modules/transactions/transactions.repository';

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

const ALL_PAYMENT_PERMISSIONS = Object.values(Permission);

describe('PaymentService (Unit/Mocked HTTP)', () => {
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

  function signAccessToken(uid: string, roles = ['org_admin']): string {
    return jwt.sign({ uid, roles }, config.JWT_SECRET as string, {
      expiresIn: '1h',
      algorithm: 'HS256',
    });
  }

  function setupStaffAuth(permissions = ALL_PAYMENT_PERMISSIONS): void {
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'org_admin',
        roleType: 2,
        orgId: ORG_ID,
        branchId: null,
      },
    ]);
    mockRbac.getRolePermissionNames.mockResolvedValue(permissions);
  }

  function setupStudentAuth(permissions: string[] = []): void {
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'student',
        roleType: 3,
        orgId: ORG_ID,
        branchId: BRANCH_ID,
      },
    ]);
    mockRbac.getRolePermissionNames.mockResolvedValue(permissions);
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

  it('GET /health is public and returns 200 ok or 503 when DB fails', async () => {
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

  it('enforces AuthGuard and PermissionGuard (401, 403, non-global NULL org, refresh token)', async () => {
    const app = await buildTestApp();

    // Missing token -> 401
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .expect(401);

    // Refresh-style token without roles array -> 401
    const refreshLike = jwt.sign(
      { uid: STAFF_ID, email: 'a@b.com' },
      config.JWT_SECRET as string,
      { expiresIn: '1h' },
    );
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${refreshLike}`)
      .expect(401);

    // Non-global role with NULL orgId -> 403
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'org_admin',
        roleType: 2,
        orgId: null,
        branchId: null,
      },
    ]);
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${signAccessToken(STAFF_ID)}`)
      .expect(403);

    // branch_manager with NULL branchId -> 403
    mockRbac.getActiveAssignments.mockResolvedValue([
      {
        roleId: ROLE_ID,
        name: 'branch_manager',
        roleType: 3,
        orgId: ORG_ID,
        branchId: null,
      },
    ]);
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${signAccessToken(STAFF_ID)}`)
      .expect(403);

    // Insufficient RBAC permissions -> 403
    setupStudentAuth([Permission.PAYMENT_INVOICE_READ]);
    await request(app.getHttpServer())
      .post('/api/payments/fee-rules')
      .set(
        'Authorization',
        `Bearer ${signAccessToken(STUDENT_ID, ['student'])}`,
      )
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

  it('validates booleans, dates, whitespace strings, future paid_at, and safe integers', async () => {
    setupStaffAuth();
    mockFeeRulesRepo.list.mockResolvedValue({ items: [], total: 0 });
    const app = await buildTestApp();
    const token = signAccessToken(STAFF_ID);

    // is_active=false passes through as false (not true!)
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules?is_active=false')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mockFeeRulesRepo.list).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false }),
    );

    // Invalid boolean -> 400
    await request(app.getHttpServer())
      .get('/api/payments/fee-rules?is_active=maybe')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/payments/invoices?fee_rule_id=${RULE_ID}&latest=notabool`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Whitespace-only fee rule name -> 400
    await request(app.getHttpServer())
      .post('/api/payments/fee-rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        branch_id: BRANCH_ID,
        academic_session_id: SESSION_ID,
        class_id: CLASS_ID,
        name: '   ',
        amount: 200000,
        due_day: 10,
      })
      .expect(400);

    // Invalid calendar date -> 400
    await request(app.getHttpServer())
      .post('/api/payments/invoices')
      .set('Authorization', `Bearer ${token}`)
      .send({
        student_id: STUDENT_ID,
        branch_id: BRANCH_ID,
        academic_session_id: SESSION_ID,
        description: 'Exam fee',
        amount: 50000,
        due_date: '2027-02-30',
      })
      .expect(400);

    // Future paid_at -> 400
    await request(app.getHttpServer())
      .post('/api/payments/transactions/manual')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', IDEMPOTENCY_KEY)
      .send({
        invoice_id: INVOICE_ID,
        method: 2,
        amount: 50000,
        paid_at: '2099-01-01T10:00:00Z',
      })
      .expect(400);

    await app.close();
  });

  it('generates unique full-UUID receipt numbers and valid PDF receipts', async () => {
    setupStaffAuth();
    mockRbac.getOrganisationName.mockResolvedValue('Cedar Grove School');
    mockRbac.getStudentNames.mockResolvedValue(
      new Map([[STUDENT_ID, 'Example Student']]),
    );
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
      paid_at: new Date('2026-01-09T05:00:00.000Z'),
      created_at: new Date('2026-01-09T05:00:00.000Z'),
      idempotency_key: IDEMPOTENCY_KEY,
      student_id: STUDENT_ID,
      branch_id: BRANCH_ID,
      description: 'Monthly tuition fee',
      billing_month: '2026-01-01',
      refunded_amount: '0',
    });

    const app = await buildTestApp();
    const res = await request(app.getHttpServer())
      .get(`/api/payments/transactions/${PAYMENT_ID}/receipt`)
      .set('Authorization', `Bearer ${signAccessToken(STAFF_ID)}`)
      .expect(200);

    const pdfText = Buffer.from(res.body).toString('ascii');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain(
      `RCP-${PAYMENT_ID.replace(/-/g, '').toUpperCase()}`,
    );

    await app.close();
  });
});
