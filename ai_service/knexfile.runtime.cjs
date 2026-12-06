const { join } = require('node:path');
if (!process.env.DATABASE_URL) throw new Error('Migration DATABASE_URL is required');
module.exports = { development: require('./migration-config.cjs')(process.env.DATABASE_URL, join(__dirname, 'dist/db/migrations'), '.js', 'ai_knex_migrations') };
