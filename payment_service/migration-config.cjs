const { join } = require('node:path');
const { readdirSync } = require('node:fs');
const knex = require('knex');

module.exports = function migrationConfig(connection, directory, extension, tableName) {
  const source = {
    async getMigrations() {
      const db = knex({ client: 'pg', connection, pool: { min: 0, max: 1 } });
      try {
        const history = (await db.schema.withSchema('public').hasTable(tableName))
          ? await db.withSchema('public').from(tableName).pluck('name')
          : [];
        return readdirSync(directory)
          .filter((file) => file.endsWith(extension))
          .sort()
          .map((file) => {
            const stem = file.slice(0, -extension.length);
            return {
              file,
              name: history.find((name) => name === stem + '.js' || name === stem + '.ts') ?? stem + '.ts',
            };
          });
      } finally {
        await db.destroy();
      }
    },
    getMigrationName: (entry) => entry.name,
    getMigration: (entry) => require(join(directory, entry.file)),
  };
  return {
    client: 'pg',
    connection,
    migrations: { schemaName: 'public', tableName, migrationSource: source },
  };
};
