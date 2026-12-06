import type { Knex } from 'knex';

const tables = ['document_chunks', 'questions', 'topics'];
export async function up(db: Knex): Promise<void> {
  for (const table of tables) {
    await db.schema.withSchema('ai').alterTable(table, (t) => {
      t.text('embedding_space_id');
      t.text('embedding_provider');
      t.text('embedding_model');
      t.integer('embedding_dimensions');
    });
    // Before this migration the only embedding implementation was normalized Titan V2 at 512 dimensions.
    await db('ai.' + table)
      .whereNotNull('embedding')
      .update({
        embedding_space_id: 'titan-v2-normalized-512',
        embedding_provider: 'bedrock',
        embedding_model: 'amazon.titan-embed-text-v2:0',
        embedding_dimensions: 512,
      });
    await db.raw(
      'alter table ?? add check ((embedding is null and num_nonnulls(embedding_space_id,embedding_provider,embedding_model,embedding_dimensions)=0) or (embedding is not null and num_nonnulls(embedding_space_id,embedding_provider,embedding_model,embedding_dimensions)=4 and embedding_dimensions=512))',
      ['ai.' + table],
    );
  }
  await db.raw(
    "alter table ai.generation_jobs drop constraint generation_jobs_job_type_check, add constraint generation_jobs_job_type_check check (job_type in ('usage','document-ingestion','embedding-generation','topic-extraction','question-generation'))",
  );
  await db.schema
    .withSchema('ai')
    .alterTable('generation_jobs', (t) =>
      t.double('estimated_usd').notNullable().defaultTo(0),
    );
  await db.raw(`insert into ai.generation_jobs (id, organisation_id, requested_by, job_type, status, idempotency_key, input_tokens, output_tokens)
    select gen_random_uuid(), organisation_id, (array_agg(requested_by))[1], 'usage', 2, 'usage/' || to_char(now() at time zone 'UTC','YYYY-MM-DD'),sum(input_tokens), sum(output_tokens)
    from ai.generation_jobs where (created_at at time zone 'UTC')::date=(now() at time zone 'UTC')::date group by organisation_id`);
}
export async function down(db: Knex): Promise<void> {
  await db('ai.generation_jobs').where({ job_type: 'usage' }).del();
  await db.raw(
    "alter table ai.generation_jobs drop constraint generation_jobs_job_type_check, add constraint generation_jobs_job_type_check check (job_type in ('document-ingestion','embedding-generation','topic-extraction','question-generation'))",
  );
  await db.schema
    .withSchema('ai')
    .alterTable('generation_jobs', (t) => t.dropColumn('estimated_usd'));
  for (const table of tables)
    await db.schema
      .withSchema('ai')
      .alterTable(table, (t) =>
        t.dropColumns(
          'embedding_space_id',
          'embedding_provider',
          'embedding_model',
          'embedding_dimensions',
        ),
      );
}
