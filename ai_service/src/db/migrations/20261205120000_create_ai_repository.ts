import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // The service owns this namespace. The vector extension is database-wide and can be shared by other schemas.
  await knex.raw('CREATE SCHEMA ai');
  await knex.raw('CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public');
  // Resolve the type even when an existing RDS installation uses a different extension schema.
  await knex.raw(`SELECT set_config('search_path', 'pg_catalog,' || quote_ident(n.nspname), true)
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'`);

  // documents holds one immutable file identity per SHA-256 digest. File bytes live in S3.
  await knex.schema.withSchema('ai').createTable('documents', (t) => {
    t.uuid('id').primary();
    // Hash the file bytes before insertion. Two uploads with different filenames can resolve to the same document ID.
    t.text('content_hash').notNullable().unique();
    t.check("content_hash ~ '^[0-9a-f]{64}$'");
    t.text('file_name').notNullable();
    t.text('s3_key').notNullable();
    t.text('mime_type').notNullable();
    t.bigInteger('file_size').notNullable();
    t.integer('page_count');
    t.check('file_size >= 0 AND (page_count IS NULL OR page_count >= 0)');
    // 0 pending, 1 processing, 2 ready, 3 failed.
    t.integer('processing_status')
      .notNullable()
      .defaultTo(0)
      .checkIn(['0', '1', '2', '3']);
    t.jsonb('metadata').notNullable().defaultTo('{}');
    t.timestamps(true, true);
  });
  // Extraction can update the page count and processing status. Changing the digest, S3 key or byte count
  // requires inserting a new document so existing chunks and citations still identify the original file.
  // The trigger checks database updates only. The uploader must also preserve the object at the S3 key.
  await knex.raw(`CREATE FUNCTION ai.keep_document_identity() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF (NEW.content_hash, NEW.s3_key, NEW.file_size) IS DISTINCT FROM
         (OLD.content_hash, OLD.s3_key, OLD.file_size) THEN
        RAISE EXCEPTION 'Changed file content requires a new document';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER preserve_document BEFORE UPDATE ON ai.documents
    FOR EACH ROW EXECUTE FUNCTION ai.keep_document_identity()`);

  // document_access records explicit organisation grants independently of file deduplication.
  await knex.schema.withSchema('ai').createTable('document_access', (t) => {
    t.uuid('id').primary();
    t.uuid('document_id')
      .notNullable()
      .references('id')
      .inTable('ai.documents')
      .onDelete('CASCADE');
    t.uuid('organisation_id').notNullable();
    t.text('file_name');
    // Backend UUIDs identify the grantee and uploader. The trusted writer validates them when granting access.
    t.uuid('uploaded_by').notNullable();
    t.timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    // The unique pair records one grant per tenant. The reverse index lists documents for a tenant.
    // Revoking one grant leaves the document, its chunks and other tenants’ grants intact.
    t.unique(['document_id', 'organisation_id']);
    t.index(['organisation_id', 'document_id']);
  });

  // document_chunks holds ordered RAG passages, table text and image descriptions with S3 references.
  await knex.schema.withSchema('ai').createTable('document_chunks', (t) => {
    t.uuid('id').primary();
    t.uuid('document_id')
      .notNullable()
      .references('id')
      .inTable('ai.documents')
      .onDelete('CASCADE');
    t.integer('chunk_index').notNullable();
    t.check('chunk_index >= 0');
    // A chunk is one retrievable unit. For a diagram, content can hold its description while metadata
    // holds the image key. The embedding may arrive later, after extraction succeeds.
    t.text('chunk_type')
      .notNullable()
      .checkIn(['text', 'image', 'table', 'mixed']);
    t.integer('page_number').checkPositive();
    t.text('content').notNullable();
    t.jsonb('metadata').notNullable().defaultTo('{}');
    t.specificType('embedding', 'vector(512)');
    t.timestamps(true, true);
    // Chunk positions restart for each document. This index also supports reading one document in sequence.
    t.unique(['document_id', 'chunk_index']);
  });

  // topics is the shared educational taxonomy. Each canonical name belongs to one parent or the root.
  await knex.schema.withSchema('ai').createTable('topics', (t) => {
    t.uuid('id').primary();
    // A null parent marks a root. RESTRICT requires children to be moved or removed before deleting their parent.
    t.uuid('parent_id')
      .references('id')
      .inTable('ai.topics')
      .onDelete('RESTRICT');
    t.text('name').notNullable();
    t.check("btrim(name) <> '' AND parent_id IS DISTINCT FROM id");
    t.text('description');
    t.jsonb('aliases').notNullable().defaultTo('[]');
    t.specificType('embedding', 'vector(512)');
    t.timestamps(true, true);
  });
  // PostgreSQL normally treats NULLs as distinct in unique indexes. Give roots their own name index
  // and scope child names to their parent. Both compare trimmed, lowercase names and preserve the display spelling.
  await knex.raw(`CREATE UNIQUE INDEX topics_root_name ON ai.topics (lower(btrim(name))) WHERE parent_id IS NULL;
    CREATE UNIQUE INDEX topics_child_name ON ai.topics (parent_id, lower(btrim(name))) WHERE parent_id IS NOT NULL`);
}

export async function down(knex: Knex): Promise<void> {
  // Drop dependent tables first. Dropping documents removes its trigger, so the function can then be removed.
  // Dropping the empty schema leaves the database-wide vector extension available to other services.
  for (const table of [
    'topics',
    'document_chunks',
    'document_access',
    'documents',
  ]) {
    await knex.schema.withSchema('ai').dropTable(table);
  }
  await knex.raw('DROP FUNCTION ai.keep_document_identity(); DROP SCHEMA ai');
}
