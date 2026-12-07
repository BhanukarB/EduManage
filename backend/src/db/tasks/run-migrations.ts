import { MigrationsService } from '../migrations.service';

async function main(): Promise<void> {
  const migrations = new MigrationsService();
  try {
    await migrations.runMigrations();
  } finally {
    await migrations.onApplicationShutdown();
  }
}

void main().catch(() => {
  console.error('Database migration failed');
  process.exitCode = 1;
});
