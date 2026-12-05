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

function configuration(directory, tableName) {
  return {
    client: 'pg',
    connection,
    migrations: {
      directory: join(__dirname, 'src/db', directory),
      loadExtensions: ['.ts'],
      schemaName: 'public',
      tableName,
    },
  };
}

require('ts-node/register');
module.exports = {
  development: configuration('migrations', 'ai_knex_migrations'),
  vectors: configuration('vector-migrations', 'ai_vector_knex_migrations'),
};
