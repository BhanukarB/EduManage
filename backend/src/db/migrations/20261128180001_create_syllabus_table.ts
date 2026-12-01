import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('syllabus_table', (table) => {
    table.uuid('id').primary().notNullable();
    table.string('org_id').notNullable();
    table.string('branch_id').nullable();
    table.string('class_id').notNullable();
    table.string('subject_id').nullable();
    table.string('academic_session_id');
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('syllabus_topics', (table) => {
    table.uuid('id').primary().notNullable();
    table.string('syllabus_id').notNullable();
    table.string('topic').nullable();
    table.text('details');
  });


  await knex.schema.createTable('batch_section_syllabus', (table) => {
    table.uuid('id').primary().notNullable();
    table.string('syllabus_id').notNullable();
    table.string('syllabus_topic_id').nullable();
    table.string('batch_id');
    table.string('section_id'); // which teacher taught this topic
    table.string('teacher_user_id');
    table.text('study_material'); // the links to the study material (either link of a file on cloud or a web url)
    table.date('started_on'); // date when this topic was started
    table.date('covered_on'); // date when this topic was fully covered
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('syllabus_table');
  await knex.schema.dropTable('syllabus_topics');
  await knex.schema.dropTable('batch_section_syllabus');
}
