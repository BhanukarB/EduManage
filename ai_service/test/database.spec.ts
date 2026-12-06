import { Database } from '../src/modules/common/database';
import { config } from '../src/modules/common/config';

const mockTransaction = jest.fn();
const mockRawPool = jest.fn();
const mockDestroy = jest.fn();

jest.mock('knex', () =>
  jest.fn(() => ({
    raw: mockRawPool,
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

  it('verifies active RLS once per pool and sets transaction-local ai.organisation_id per tenant call', async () => {
    mockRawPool.mockResolvedValueOnce({ rows: [{ safe: true }] });
    const trxRaw = jest.fn().mockResolvedValue({ rows: [] });
    mockTransaction.mockImplementation(async (cb) => cb({ raw: trxRaw }));

    const db = new Database();
    const org1 = '11111111-1111-4111-8111-111111111111';
    const org2 = '22222222-2222-4222-8222-222222222222';

    await expect(db.tenant(org1, async () => 'ok1')).resolves.toBe('ok1');
    await expect(db.tenant(org2, async () => 'ok2')).resolves.toBe('ok2');

    expect(mockRawPool).toHaveBeenCalledTimes(1);
    expect(trxRaw).toHaveBeenNthCalledWith(
      1,
      "select set_config('ai.organisation_id', ?, true)",
      [org1],
    );
    expect(trxRaw).toHaveBeenNthCalledWith(
      2,
      "select set_config('ai.organisation_id', ?, true)",
      [org2],
    );
  });

  it('rejects pooled connections if RLS is bypassed or inactive', async () => {
    mockRawPool.mockResolvedValueOnce({ rows: [{ safe: false }] });

    const db = new Database();
    await expect(
      db.tenant('11111111-1111-4111-8111-111111111111', async () => 'nope'),
    ).rejects.toThrow('Tenant database login requires active RLS');
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
