import type { Knex } from 'knex';

// Backward-compatible indexes that accelerate hybrid keyword + semantic retrieval
// and type-aware (equation/table/diagram) chunk prioritization without altering
// existing columns, rows, or embeddings.
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS document_chunks_search
      ON ai.document_chunks USING gin (to_tsvector('simple', content));
    CREATE INDEX IF NOT EXISTS document_chunks_doc_type_page
      ON ai.document_chunks (document_id, chunk_type, page_number, chunk_index);
    CREATE INDEX IF NOT EXISTS documents_topic_ids_gin
      ON ai.documents USING gin ((metadata->'topicIds'));
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`
    DROP INDEX IF EXISTS ai.documents_topic_ids_gin;
    DROP INDEX IF EXISTS ai.document_chunks_doc_type_page;
    DROP INDEX IF EXISTS ai.document_chunks_search;
  `);
}
