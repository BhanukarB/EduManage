import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Extend assessments_table with max_attempts
  const hasMaxAttempts = await knex.schema.hasColumn('assessments_table', 'max_attempts');
  if (!hasMaxAttempts) {
    await knex.schema.alterTable('assessments_table', (table) => {
      table.integer('max_attempts').notNullable().defaultTo(1);
    });
  }

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessments_max_attempts_check') THEN
        ALTER TABLE assessments_table
          ADD CONSTRAINT assessments_max_attempts_check
          CHECK (max_attempts >= 1);
      END IF;
    END $$;
  `);

  // 2. Extend question_bank_table with optional branch_id / class_id scope
  const hasBranchId = await knex.schema.hasColumn('question_bank_table', 'branch_id');
  const hasClassId = await knex.schema.hasColumn('question_bank_table', 'class_id');
  if (!hasBranchId || !hasClassId) {
    await knex.schema.alterTable('question_bank_table', (table) => {
      if (!hasBranchId) table.uuid('branch_id').nullable();
      if (!hasClassId) table.uuid('class_id').nullable();
    });
  }

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS question_bank_org_subject_status_idx
    ON question_bank_table (org_id, subject_id, status)
  `);

  // 3. Create assessment_attempts_table
  const hasAttempts = await knex.schema.hasTable('assessment_attempts_table');
  if (!hasAttempts) {
    await knex.schema.createTable('assessment_attempts_table', (table) => {
      table.uuid('id').primary().notNullable();
      table.uuid('assessment_id').notNullable().references('id').inTable('assessments_table').onDelete('CASCADE');
      table.uuid('student_user_id').notNullable().references('id').inTable('users_table').onDelete('CASCADE');
      table.integer('attempt_number').notNullable().defaultTo(1);
      table.text('status').notNullable().defaultTo('in_progress');
      table.timestamp('started_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('expires_at', { useTz: true }).nullable();
      table.timestamp('submitted_at', { useTz: true }).nullable();
      table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.decimal('obtained_marks', 10, 2).nullable();
      table.decimal('total_marks_snapshot', 10, 2).notNullable().defaultTo(0);
      table.uuid('graded_by').nullable();
      table.timestamp('graded_at', { useTz: true }).nullable();
    });
  }

  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_attempts_status_check') THEN
        ALTER TABLE assessment_attempts_table
          ADD CONSTRAINT assessment_attempts_status_check
          CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'graded'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assessment_attempts_number_check') THEN
        ALTER TABLE assessment_attempts_table
          ADD CONSTRAINT assessment_attempts_number_check
          CHECK (attempt_number >= 1);
      END IF;
    END $$;
  `);

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_attempts_unique_number
    ON assessment_attempts_table (assessment_id, student_user_id, attempt_number)
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_attempts_one_in_progress
    ON assessment_attempts_table (assessment_id, student_user_id)
    WHERE status = 'in_progress'
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_attempts_expiry_idx
    ON assessment_attempts_table (assessment_id, status, expires_at)
  `);
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS assessment_attempts_student_idx
    ON assessment_attempts_table (student_user_id, assessment_id, status)
  `);

  // 4. Create assessment_answers_table
  const hasAnswers = await knex.schema.hasTable('assessment_answers_table');
  if (!hasAnswers) {
    await knex.schema.createTable('assessment_answers_table', (table) => {
      table.uuid('id').primary().notNullable();
      table.uuid('attempt_id').notNullable().references('id').inTable('assessment_attempts_table').onDelete('CASCADE');
      table.uuid('assessment_question_id').notNullable().references('id').inTable('assessment_questions_table').onDelete('CASCADE');
      table.jsonb('selected_options').nullable();
      table.text('answer_text').nullable();
      table.boolean('is_correct').nullable();
      table.decimal('marks_awarded', 10, 2).nullable();
      table.text('teacher_feedback').nullable();
      table.timestamp('answered_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    });
  }

  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS assessment_answers_attempt_question_unique
    ON assessment_answers_table (attempt_id, assessment_question_id)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('assessment_answers_table');
  await knex.schema.dropTableIfExists('assessment_attempts_table');
  await knex.raw('DROP INDEX IF EXISTS question_bank_org_subject_status_idx');
  await knex.schema.alterTable('question_bank_table', (table) => {
    table.dropColumn('class_id');
    table.dropColumn('branch_id');
  });
  await knex.raw('ALTER TABLE assessments_table DROP CONSTRAINT IF EXISTS assessments_max_attempts_check');
  await knex.schema.alterTable('assessments_table', (table) => {
    table.dropColumn('max_attempts');
  });
}
