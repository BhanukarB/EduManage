import { MigrationsService } from '../src/modules/common/migrations.service';

const mockLatest = jest.fn();
const mockDestroy = jest.fn();

jest.mock('knex', () =>
  jest.fn(() => ({
    migrate: { latest: mockLatest },
    destroy: mockDestroy,
  })),
);

describe('MigrationsService', () => {
  const prevAuto = process.env.AI_AUTO_MIGRATE;
  const prevHost = process.env.DB_HOST;
  const prevName = process.env.DB_NAME;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.AI_AUTO_MIGRATE;
    process.env.DB_HOST = 'localhost';
    process.env.DB_NAME = 'classmanage';
  });

  afterAll(() => {
    if (prevAuto === undefined) delete process.env.AI_AUTO_MIGRATE;
    else process.env.AI_AUTO_MIGRATE = prevAuto;
    if (prevHost === undefined) delete process.env.DB_HOST;
    else process.env.DB_HOST = prevHost;
    if (prevName === undefined) delete process.env.DB_NAME;
    else process.env.DB_NAME = prevName;
  });

  it('runs ai_knex_migrations on startup when enabled', async () => {
    mockLatest.mockResolvedValueOnce([1, ['20261205120000_create_ai_repository.js']]);
    const service = new MigrationsService();
    await service.onModuleInit();

    expect(mockLatest).toHaveBeenCalledWith(
      expect.objectContaining({
        tableName: 'ai_knex_migrations',
        schemaName: 'public',
        loadExtensions: ['.js'],
      }),
    );
    expect(mockDestroy).toHaveBeenCalledTimes(1);
  });

  it('skips automatic migrations when AI_AUTO_MIGRATE=false', async () => {
    process.env.AI_AUTO_MIGRATE = 'false';
    const service = new MigrationsService();
    await service.onModuleInit();

    expect(mockLatest).not.toHaveBeenCalled();
  });
});
