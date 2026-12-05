import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // Look up the installed pgvector schema so vector(512) resolves for this migration transaction.
  await knex.raw(`SELECT set_config('search_path', 'pg_catalog,' || quote_ident(n.nspname), true)
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector'`);

  // questions holds reusable Q&A independently of source documents and taxonomy. Sharing is explicit.
  await knex.schema.withSchema('ai').createTable('questions', (t) => {
    t.uuid('id').primary();
    t.text('question').notNullable();
    t.text('answer').notNullable();
    t.text('explanation');
    t.integer('question_type').notNullable();
    t.text('difficulty').notNullable();
    t.text('grade_level').notNullable();
    t.text('language').notNullable();
    t.jsonb('options');
    t.jsonb('metadata');
    t.text('content_hash').notNullable();
    t.check("content_hash ~ '^[0-9a-f]{64}$'");
    t.specificType('embedding', 'vector(512)');
    // Origin records how the question was created. A document-generated question defaults to private just like
    // a teacher-created one. A shared row requires explicit shared visibility and a null organisation ID.
    t.text('origin')
      .notNullable()
      .checkIn([
        'document-generated',
        'topic-generated',
        'student-asked',
        'teacher-created',
      ]);
    t.text('visibility')
      .notNullable()
      .defaultTo('organisation-private')
      .checkIn(['shared', 'organisation-private']);
    t.uuid('organisation_id');
    t.check("(visibility = 'shared') = (organisation_id IS NULL)");
    // 0 pending review, 1 verified, 2 rejected.
    t.integer('verification_status')
      .notNullable()
      .defaultTo(0)
      .checkIn(['0', '1', '2']);
    t.text('model_id');
    t.timestamps(true, true);
    for (const column of [
      'grade_level',
      'language',
      'question_type',
      'difficulty',
      'verification_status',
    ]) {
      t.index(column);
    }
  });

  // Each partial index checks a different deduplication scope. The same digest can appear once in the shared
  // collection and once per private organisation. The GIN index searches words in both the question and answer
  // using the simple text configuration, which avoids language-specific stemming.
  await knex.raw(`
    CREATE UNIQUE INDEX questions_shared_hash ON ai.questions (content_hash) WHERE visibility = 'shared';
    CREATE UNIQUE INDEX questions_private_hash ON ai.questions (organisation_id, content_hash)
      WHERE visibility = 'organisation-private';
    CREATE INDEX questions_search ON ai.questions USING gin
      (to_tsvector('simple', question || ' ' || answer));
  `);

  // question_topics classifies a reusable question under any number of educational topics.
  await knex.schema.withSchema('ai').createTable('question_topics', (t) => {
    t.uuid('question_id')
      .notNullable()
      .references('id')
      .inTable('ai.questions')
      .onDelete('CASCADE');
    t.uuid('topic_id')
      .notNullable()
      .references('id')
      .inTable('ai.topics')
      .onDelete('CASCADE');
    t.timestamp('created_at', { useTz: true })
      .notNullable()
      .defaultTo(knex.fn.now());
    // The primary key prevents duplicate assignments and lists topics for a question. The reverse index
    // supports the other direction, such as retrieving all questions on photosynthesis.
    t.primary(['question_id', 'topic_id']);
    t.index(['topic_id', 'question_id']);
  });

  // question_documents records supporting evidence separately for each question and source document.
  await knex.schema.withSchema('ai').createTable('question_documents', (t) => {
    t.uuid('question_id')
      .notNullable()
      .references('id')
      .inTable('ai.questions')
      .onDelete('CASCADE');
    t.uuid('document_id')
      .notNullable()
      .references('id')
      .inTable('ai.documents')
      .onDelete('CASCADE');
    // Store page numbers, chunk IDs and image references for this document here. Verification on this row
    // records whether this source supports the answer. Another document can have a different review outcome.
    t.jsonb('sources').notNullable();
    t.float('relevance_score');
    t.integer('verification_status')
      .notNullable()
      .defaultTo(0)
      .checkIn(['0', '1', '2']);
    t.timestamps(true, true);
    // Each pair has one evidence record. Deleting either endpoint removes its link while preserving the other endpoint.
    t.primary(['question_id', 'document_id']);
    t.index(['document_id', 'question_id']);
  });

  // generation_jobs tracks tenant-owned SQS work, retries, model usage and generated or reused IDs.
  await knex.schema.withSchema('ai').createTable('generation_jobs', (t) => {
    t.uuid('id').primary();
    t.uuid('document_id')
      .references('id')
      .inTable('ai.documents')
      .onDelete('RESTRICT');
    t.uuid('organisation_id').notNullable();
    t.uuid('requested_by').notNullable();
    t.text('job_type')
      .notNullable()
      .checkIn([
        'document-ingestion',
        'embedding-generation',
        'topic-extraction',
        'question-generation',
      ]);
    // 0 queued, 1 running, 2 completed, 3 failed.
    t.integer('status')
      .notNullable()
      .defaultTo(0)
      .checkIn(['0', '1', '2', '3']);
    t.text('idempotency_key').notNullable();
    // Topic-only jobs can omit document_id. Configuration can describe several documents or topics and
    // generation parameters. IDs embedded in JSON require validation and authorisation by the submitting service.
    t.jsonb('configuration').notNullable().defaultTo('{}');
    t.jsonb('result');
    t.integer('retry_count').notNullable().defaultTo(0);
    t.text('model_id');
    t.bigInteger('input_tokens');
    t.bigInteger('output_tokens');
    t.check(
      'retry_count >= 0 AND (input_tokens IS NULL OR input_tokens >= 0) AND (output_tokens IS NULL OR output_tokens >= 0)',
    );
    t.text('error_message');
    t.timestamps(true, true);
    t.timestamp('started_at', { useTz: true });
    t.timestamp('completed_at', { useTz: true });
    // Retries can look up the original request by tenant and key. Different tenants may reuse the same key.
    // The status/time index supports finding the oldest queued jobs.
    t.unique(['organisation_id', 'idempotency_key']);
    t.index(['status', 'created_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  // Remove the association tables before questions to release their foreign keys. Documents and topics
  // belong to the earlier migration and survive rollback of this one.
  for (const table of [
    'generation_jobs',
    'question_documents',
    'question_topics',
    'questions',
  ]) {
    await knex.schema.withSchema('ai').dropTable(table);
  }
}
