import type { Knex } from 'knex';

// The authenticated service sets this transaction-local value. Tenant connections must use
// a non-owner role without BYPASSRLS. Grants, ingestion and publication use a trusted writer.
// A missing or empty setting becomes SQL NULL. Tenant equality checks then grant no private rows.
const organisation =
  "nullif(current_setting('ai.organisation_id', true), '')::uuid";
const policies = {
  document_access: `organisation_id = ${organisation}`,
  // The subqueries see document_access through its own policy. Revoking a grant removes that tenant’s
  // read access to the document and all of its chunks.
  documents:
    'EXISTS (SELECT 1 FROM ai.document_access a WHERE a.document_id = documents.id)',
  document_chunks:
    'EXISTS (SELECT 1 FROM ai.document_access a WHERE a.document_id = document_chunks.document_id)',
  // The taxonomy is common to all tenants. Questions have their own publication and ownership rules.
  topics: 'true',
  questions: `visibility = 'shared' OR organisation_id = ${organisation}`,
  question_topics:
    'EXISTS (SELECT 1 FROM ai.questions q WHERE q.id = question_topics.question_id)',
  // Both endpoints must be visible. A shared question can cite a private document without exposing
  // its pages, image references or even the citation row to another organisation.
  question_documents: `EXISTS (SELECT 1 FROM ai.questions q WHERE q.id = question_documents.question_id)
    AND EXISTS (SELECT 1 FROM ai.document_access a WHERE a.document_id = question_documents.document_id)`,
  // The requesting organisation owns the job history, including inputs, results and failure details.
  generation_jobs: `organisation_id = ${organisation}`,
};

export async function up(knex: Knex): Promise<void> {
  // Each SELECT policy filters rows for roles that already have table privileges. With RLS enabled,
  // these read policies give tenant roles no write path. The ?? placeholders quote table identifiers.
  for (const [table, predicate] of Object.entries(policies)) {
    await knex.raw(
      `ALTER TABLE ai.?? ENABLE ROW LEVEL SECURITY;
      CREATE POLICY tenant_read ON ai.?? FOR SELECT USING (${predicate})`,
      [table, table],
    );
  }
}

export async function down(knex: Knex): Promise<void> {
  // This rollback disables tenant filtering on these tables. Existing SQL privileges still apply.
  for (const table of Object.keys(policies)) {
    await knex.raw(
      'DROP POLICY tenant_read ON ai.??; ALTER TABLE ai.?? DISABLE ROW LEVEL SECURITY',
      [table, table],
    );
  }
}
