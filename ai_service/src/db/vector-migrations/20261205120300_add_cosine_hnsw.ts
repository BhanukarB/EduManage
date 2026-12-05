import type { Knex } from 'knex';

// Each of these tables stores 512-dimensional embeddings. Building HNSW indexes separately lets
// operators defer their storage and build cost until similarity searches need them.
const tables = ['document_chunks', 'topics', 'questions'];

export async function up(knex: Knex): Promise<void> {
  // Resolve vector_cosine_ops in the schema where pgvector is installed, including custom installations.
  await knex.raw(`SELECT set_config('search_path', 'pg_catalog,' || quote_ident(n.nspname), true)
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'`);
  // HNSW accelerates approximate nearest-neighbour queries such as ORDER BY embedding <=> query_vector
  // LIMIT k. The cosine operator class matches that distance operator. Rows awaiting embeddings are omitted.
  for (const table of tables) {
    await knex.raw(
      'CREATE INDEX ?? ON ai.?? USING hnsw (embedding vector_cosine_ops)',
      [table + '_cosine_hnsw', table],
    );
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const table of tables) {
    // Removing the index preserves stored embeddings. Cosine searches can still run using a scan.
    await knex.raw('DROP INDEX ai.??', [table + '_cosine_hnsw']);
  }
}
