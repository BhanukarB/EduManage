const { existsSync } = require('node:fs');
const { join } = require('node:path');

const env = join(__dirname, '../.env');
if (existsSync(env)) process.loadEnvFile(env);

const connection = process.env.DATABASE_URL || {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
};

const configuration = require('./migration-config.cjs');
require('ts-node/register');
module.exports = {
  development: configuration(connection, join(__dirname, 'src/db/migrations'), '.ts', 'ai_knex_migrations'),
  vectors: configuration(connection, join(__dirname, 'src/db/vector-migrations'), '.ts', 'ai_vector_knex_migrations'),
};
