import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('study_material_table', (table) => {
    table.uuid('id').primary().notNullable();
    table.string('org_id').notNullable();
    table.string('branch_id').nullable();
    table.string('class_id').notNullable();
    table.string('subject_id').nullable();
    table.string('detail'); 
    table.text('topic'); // a comma separated string of topics
    table.string('teacher_user_id')
    table.string("material_url"); // signed s3 urls of material
    table.integer("material_type"); //1 : question paper 2: study material
    table.boolean("is_active")// true false
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('study_material_table');
}
