import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Extend assessments_table
  const hasDeliveryMode = await knex.schema.hasColumn('assessments_table', 'delivery_mode');
  const hasAnswerReleaseMode = await knex.schema.hasColumn('assessments_table', 'answer_release_mode');
  const hasPublishedAt = await knex.schema.hasColumn('assessments_table', 'published_at');
  const hasUpdatedAt = await knex.schema.hasColumn('assessments_table', 'updated_at');
  const hasResultsReleasedAt = await knex.schema.hasColumn('assessments_table', 'results_released_at');

  await knex.schema.alterTable('assessments_table', (table) => {
    if (!hasDeliveryMode) {
      table.text('delivery_mode').notNullable().defaultTo('practice');
    }
    if (!hasAnswerReleaseMode) {
      table.text('answer_release_mode').notNullable().defaultTo('hidden');
    }
    if (!hasPublishedAt) {
      table.timestamp('published_at', { useTz: true }).nullable();
    }
    if (!hasUpdatedAt) {
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    }
    if (!hasResultsReleasedAt) {
      table.timestamp('results_released_at', { useTz: true }).nullable();
    }
    table.decimal('total_marks', 10, 2).nullable().alter();
    table.decimal('passing_marks', 10, 2).nullable().alter();
  });

  // Normalize any legacy status values non-destructively before adding status check
  await knex.raw(`
    UPDATE assessments_table
    SET status = CASE
      WHEN status IN ('0', 'DRAFT') THEN 'draft'
      WHEN status IN ('1', 'ACTIVE', 'PUBLISHED') THEN 'published'
      WHEN status IN ('CLOSED') THEN 'closed'
      WHEN status IN ('2', 'DELETED', 'ARCHIVED') THEN 'archived'
      WHEN status IN ('draft', 'published', 'closed', 'archived') THEN status
      ELSE 'draft'
    END
  `);

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessments_delivery_mode_check') THEN
        ALTER TABLE assessments_table
          ADD CONSTRAINT assessments_delivery_mode_check
          CHECK (delivery_mode IN ('practice', 'assignment', 'test'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessments_answer_release_mode_check') THEN
        ALTER TABLE assessments_table
          ADD CONSTRAINT assessments_answer_release_mode_check
          CHECK (answer_release_mode IN ('hidden', 'immediate', 'manual'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessments_status_check') THEN
        ALTER TABLE assessments_table
          ADD CONSTRAINT assessments_status_check
          CHECK (status IN ('draft', 'published', 'closed', 'archived'));
      END IF;
    END $$;
  `);

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessments_scope_idx
    ON assessments_table (org_id, branch_id, academic_session_id, class_id, subject_id, status, delivery_mode)
  `);

  // 2. Extend assessment_questions_table
  const hasSourceType = await knex.schema.hasColumn('assessment_questions_table', 'source_type');
  const hasExplanation = await knex.schema.hasColumn('assessment_questions_table', 'explanation_snapshot');
  const hasSourceUpdatedAt = await knex.schema.hasColumn('assessment_questions_table', 'source_updated_at');

  await knex.schema.alterTable('assessment_questions_table', (table) => {
    if (!hasSourceType) {
      table.text('source_type').notNullable().defaultTo('ai');
    }
    if (!hasExplanation) {
      table.text('explanation_snapshot').nullable();
    }
    if (!hasSourceUpdatedAt) {
      table.timestamp('source_updated_at', { useTz: true }).nullable();
    }
    table.decimal('marks', 10, 2).nullable().alter();
  });

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_questions_source_type_check') THEN
        ALTER TABLE assessment_questions_table
          ADD CONSTRAINT assessment_questions_source_type_check
          CHECK (source_type IN ('ai', 'bank'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_questions_assessment_fk') THEN
        ALTER TABLE assessment_questions_table
          ADD CONSTRAINT assessment_questions_assessment_fk
          FOREIGN KEY (assessment_id) REFERENCES assessments_table(id) ON DELETE CASCADE;
      END IF;
    END $$;
  `);

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_questions_assessment_seq_unique
    ON assessment_questions_table (assessment_id, sequence_number)
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_questions_assessment_source_unique
    ON assessment_questions_table (assessment_id, source_type, question_id)
  `);

  // 3. Extend assessment_targets_table
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_targets_one_group') THEN
        ALTER TABLE assessment_targets_table
          ADD CONSTRAINT assessment_targets_one_group
          CHECK ((section_id IS NULL) <> (batch_id IS NULL));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_targets_assessment_fk') THEN
        ALTER TABLE assessment_targets_table
          ADD CONSTRAINT assessment_targets_assessment_fk
          FOREIGN KEY (assessment_id) REFERENCES assessments_table(id) ON DELETE CASCADE;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_targets_section_fk') THEN
        ALTER TABLE assessment_targets_table
          ADD CONSTRAINT assessment_targets_section_fk
          FOREIGN KEY (section_id) REFERENCES sections_table(id) ON DELETE RESTRICT;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_targets_batch_fk') THEN
        ALTER TABLE assessment_targets_table
          ADD CONSTRAINT assessment_targets_batch_fk
          FOREIGN KEY (batch_id) REFERENCES batches_table(id) ON DELETE RESTRICT;
      END IF;
    END $$;
  `);

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_targets_assessment_section_unique
    ON assessment_targets_table (assessment_id, section_id)
    WHERE section_id IS NOT NULL
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_targets_assessment_batch_unique
    ON assessment_targets_table (assessment_id, batch_id)
    WHERE batch_id IS NOT NULL
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_targets_section_status_idx
    ON assessment_targets_table (section_id, status, assessment_id)
    WHERE section_id IS NOT NULL
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_targets_batch_status_idx
    ON assessment_targets_table (batch_id, status, assessment_id)
    WHERE batch_id IS NOT NULL
  `);
}

export async function down(knex: Knex): Promise<void> {

  await knex.raw('DROP INDEX IF EXISTS assessment_targets_batch_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_section_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_assessment_batch_unique');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_assessment_section_unique');
  await knex.raw(`
    ALTER TABLE assessment_targets_table
      DROP CONSTRAINT IF EXISTS assessment_targets_batch_fk,
      DROP CONSTRAINT IF EXISTS assessment_targets_section_fk,
      DROP CONSTRAINT IF EXISTS assessment_targets_assessment_fk,
      DROP CONSTRAINT IF EXISTS assessment_targets_one_group
  `);

  await knex.raw('DROP INDEX IF EXISTS assessment_questions_assessment_source_unique');
  await knex.raw('DROP INDEX IF EXISTS assessment_questions_assessment_seq_unique');
  await knex.raw(`
    ALTER TABLE assessment_questions_table
      DROP CONSTRAINT IF EXISTS assessment_questions_assessment_fk,
      DROP CONSTRAINT IF EXISTS assessment_questions_source_type_check
  `);
  await knex.schema.alterTable('assessment_questions_table', (table) => {
    table.dropColumn('source_updated_at');
    table.dropColumn('explanation_snapshot');
    table.dropColumn('source_type');
  });

  await knex.raw('DROP INDEX IF EXISTS assessments_scope_idx');
  await knex.raw(`
    ALTER TABLE assessments_table
      DROP CONSTRAINT IF EXISTS assessments_status_check,
      DROP CONSTRAINT IF EXISTS assessments_answer_release_mode_check,
      DROP CONSTRAINT IF EXISTS assessments_delivery_mode_check
  `);
  await knex.schema.alterTable('assessments_table', (table) => {
    table.dropColumn('results_released_at');
    table.dropColumn('updated_at');
    table.dropColumn('published_at');
    table.dropColumn('answer_release_mode');
    table.dropColumn('delivery_mode');
  });
}
