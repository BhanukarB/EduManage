import { Database } from './database';
import { config } from './config';

const mockTransaction = jest.fn();
const mockDestroy = jest.fn();

jest.mock('knex', () =>
  jest.fn(() => ({
    transaction: mockTransaction,
    destroy: mockDestroy,
  })),
);

describe('Database RLS tenant isolation', () => {
  const prevTenant = config.AI_TENANT_DATABASE_URL;
  const prevWriter = config.AI_WRITER_DATABASE_URL;

  beforeEach(() => {
    jest.clearAllMocks();
    config.AI_TENANT_DATABASE_URL =
      'postgres://ai_tenant:pw@localhost:5432/classmanage';
    config.AI_WRITER_DATABASE_URL =
      'postgres://ai_writer:pw@localhost:5432/classmanage';
  });

  afterAll(() => {
    config.AI_TENANT_DATABASE_URL = prevTenant;
    config.AI_WRITER_DATABASE_URL = prevWriter;
  });

  it('sets transaction-local ai.organisation_id and verifies active RLS', async () => {
    const raw = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ safe: true }] })
      .mockResolvedValueOnce({ rows: [] });
    mockTransaction.mockImplementation(async (cb) => cb({ raw }));

    const db = new Database();
    const orgId = '11111111-1111-4111-8111-111111111111';
    const result = await db.tenant(orgId, async () => 'ok');

    expect(result).toBe('ok');
    expect(raw).toHaveBeenNthCalledWith(
      2,
      "select set_config('ai.organisation_id', ?, true)",
      [orgId],
    );
  });

  it('rejects pooled connections if RLS is bypassed or inactive', async () => {
    const raw = jest.fn().mockResolvedValueOnce({ rows: [{ safe: false }] });
    mockTransaction.mockImplementation(async (cb) => cb({ raw }));

    const db = new Database();
    await expect(
      db.tenant('11111111-1111-4111-8111-111111111111', async () => 'nope'),
    ).rejects.toThrow('Tenant database login requires active RLS');
  });
});
