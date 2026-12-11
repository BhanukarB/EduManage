const { existsSync } = require('node:fs');
const { join } = require('node:path');

const env = join(__dirname, '../.env');
if (existsSync(env)) process.loadEnvFile(env);

const connection = process.env.PAYMENT_MIGRATION_DATABASE_URL ||
  process.env.PAYMENT_DATABASE_URL ||
  process.env.DATABASE_URL || {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'classmanage',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  };

const configuration = require('./migration-config.cjs');
require('ts-node/register');
module.exports = {
  development: configuration(
    connection,
    join(__dirname, 'src/db/migrations'),
    '.ts',
    'payment_knex_migrations',
  ),
};
