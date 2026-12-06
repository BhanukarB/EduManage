import type { Knex } from 'knex';

// Runtime roles are provisioned separately from migrations. Local test databases
// need not provision them. Never grant ownership or BYPASSRLS to runtime roles.
const tables = [
  'documents',
  'document_access',
  'document_chunks',
  'topics',
  'questions',
  'question_topics',
  'question_documents',
  'generation_jobs',
];

export async function up(db: Knex): Promise<void> {
  await db.raw(`
    DO $$
    DECLARE
      t text;
      r text;
    BEGIN
      FOREACH r IN ARRAY ARRAY['ai_tenant', 'ai_writer']
      LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
          EXECUTE format('GRANT USAGE ON SCHEMA ai TO %I', r);
          FOREACH t IN ARRAY ARRAY['documents','document_access','document_chunks','topics','questions','question_topics','question_documents','generation_jobs']
          LOOP
            IF r = 'ai_tenant' THEN
              EXECUTE format('GRANT SELECT ON ai.%I TO ai_tenant', t);
            ELSE
              EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ai.%I TO ai_writer', t);
              IF NOT EXISTS (
                SELECT 1 FROM pg_policies
                WHERE schemaname = 'ai' AND tablename = t AND policyname = 'writer_access'
              ) THEN
                EXECUTE format(
                  'CREATE POLICY writer_access ON ai.%I FOR ALL TO ai_writer USING (true) WITH CHECK (true)', t
                );
              END IF;
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END $$;
  `);
}

export async function down(db: Knex): Promise<void> {
  for (const table of tables) {
    await db.raw('DROP POLICY IF EXISTS writer_access ON ai.??', [table]);
  }
  await db.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_tenant') THEN
        REVOKE SELECT ON ALL TABLES IN SCHEMA ai FROM ai_tenant;
        REVOKE USAGE ON SCHEMA ai FROM ai_tenant;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_writer') THEN
        REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ai FROM ai_writer;
        REVOKE USAGE ON SCHEMA ai FROM ai_writer;
      END IF;
    END $$;
  `);
}
