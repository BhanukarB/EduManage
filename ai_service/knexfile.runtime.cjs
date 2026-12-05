const { join } = require('node:path');
const { readdirSync } = require('node:fs');
if (!process.env.DATABASE_URL) throw new Error('Migration DATABASE_URL is required');
const directory = join(__dirname, 'dist/db/migrations');
// Preserve the original TypeScript migration names in Knex history.
const migrationSource = {
  getMigrations: async () => readdirSync(directory).filter((f) => f.endsWith('.js')).sort(),
  getMigrationName: (f) => f.replace(/\.js$/, '.ts'),
  getMigration: (f) => require(join(directory, f)),
};
module.exports = {
  development: {
    client: 'pg',
    connection: process.env.DATABASE_URL,
    pool: { min: 0, max: 2 },
    migrations: {
      migrationSource,
      schemaName: 'public',
      tableName: 'ai_knex_migrations',
    },
  },
};
