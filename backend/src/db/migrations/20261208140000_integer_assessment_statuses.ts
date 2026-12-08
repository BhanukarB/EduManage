import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Drop dependent indexes and string check constraints
  await knex.raw('DROP INDEX IF EXISTS assessments_scope_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_section_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_batch_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_one_in_progress');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_expiry_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_student_idx');

  await knex.raw('ALTER TABLE assessments_table DROP CONSTRAINT IF EXISTS assessments_status_check');
  await knex.raw('ALTER TABLE assessment_targets_table DROP CONSTRAINT IF EXISTS assessment_targets_status_check');
  await knex.raw('ALTER TABLE assessment_attempts_table DROP CONSTRAINT IF EXISTS assessment_attempts_status_check');

  // 2. Convert assessments_table.status -> integer (0: draft, 1: published, 2: closed, 3: archived)
  await knex.raw(`
    ALTER TABLE assessments_table
      ALTER COLUMN status TYPE integer
      USING CASE status
        WHEN 'draft' THEN 0
        WHEN 'published' THEN 1
        WHEN 'closed' THEN 2
        WHEN 'archived' THEN 3
        ELSE 0
      END,
      ALTER COLUMN status SET DEFAULT 0,
      ALTER COLUMN status SET NOT NULL
  `);

  // 3. Convert assessment_targets_table.status -> integer (0: inactive, 1: active, 2: deleted)
  await knex.raw(`
    ALTER TABLE assessment_targets_table
      ALTER COLUMN status TYPE integer
      USING CASE status
        WHEN 'inactive' THEN 0
        WHEN 'active' THEN 1
        WHEN 'deleted' THEN 2
        ELSE 1
      END,
      ALTER COLUMN status SET DEFAULT 1,
      ALTER COLUMN status SET NOT NULL
  `);

  // 4. Convert assessment_attempts_table.status -> integer (0: in_progress, 1: submitted, 2: auto_submitted, 3: graded)
  await knex.raw(`
    ALTER TABLE assessment_attempts_table
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE integer
      USING CASE status
        WHEN 'in_progress' THEN 0
        WHEN 'submitted' THEN 1
        WHEN 'auto_submitted' THEN 2
        WHEN 'graded' THEN 3
        ELSE 0
      END,
      ALTER COLUMN status SET DEFAULT 0,
      ALTER COLUMN status SET NOT NULL
  `);

  // 5. Add integer check constraints and recreate indexes
  await knex.raw(`
    ALTER TABLE assessments_table
      ADD CONSTRAINT assessments_status_check CHECK (status IN (0, 1, 2, 3));
    ALTER TABLE assessment_targets_table
      ADD CONSTRAINT assessment_targets_status_check CHECK (status IN (0, 1, 2));
    ALTER TABLE assessment_attempts_table
      ADD CONSTRAINT assessment_attempts_status_check CHECK (status IN (0, 1, 2, 3));
  `);

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessments_scope_idx
    ON assessments_table (org_id, branch_id, academic_session_id, class_id, subject_id, status, delivery_mode)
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
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_attempts_one_in_progress
    ON assessment_attempts_table (assessment_id, student_user_id)
    WHERE status = 0
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_attempts_expiry_idx
    ON assessment_attempts_table (assessment_id, status, expires_at)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_attempts_student_idx
    ON assessment_attempts_table (student_user_id, assessment_id, status)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('DROP INDEX IF EXISTS assessments_scope_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_section_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_targets_batch_status_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_one_in_progress');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_expiry_idx');
  await knex.raw('DROP INDEX IF EXISTS assessment_attempts_student_idx');

  await knex.raw('ALTER TABLE assessments_table DROP CONSTRAINT IF EXISTS assessments_status_check');
  await knex.raw('ALTER TABLE assessment_targets_table DROP CONSTRAINT IF EXISTS assessment_targets_status_check');
  await knex.raw('ALTER TABLE assessment_attempts_table DROP CONSTRAINT IF EXISTS assessment_attempts_status_check');

  await knex.raw(`
    ALTER TABLE assessments_table
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE varchar(255)
      USING CASE status
        WHEN 0 THEN 'draft'
        WHEN 1 THEN 'published'
        WHEN 2 THEN 'closed'
        WHEN 3 THEN 'archived'
        ELSE 'draft'
      END
  `);
  await knex.raw(`
    ALTER TABLE assessment_targets_table
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE varchar(255)
      USING CASE status
        WHEN 0 THEN 'inactive'
        WHEN 1 THEN 'active'
        WHEN 2 THEN 'deleted'
        ELSE 'active'
      END
  `);
  await knex.raw(`
    ALTER TABLE assessment_attempts_table
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE text
      USING CASE status
        WHEN 0 THEN 'in_progress'
        WHEN 1 THEN 'submitted'
        WHEN 2 THEN 'auto_submitted'
        WHEN 3 THEN 'graded'
        ELSE 'in_progress'
      END,
      ALTER COLUMN status SET DEFAULT 'in_progress'
  `);
}
