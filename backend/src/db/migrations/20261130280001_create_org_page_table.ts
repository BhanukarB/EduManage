import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('org_page_table', (table) => {
    table.uuid('id').primary().notNullable();
    table
      .uuid('org_id')
      .notNullable()
      .references('id')
      .inTable('organisations')
      .onDelete('CASCADE');
    table.string('stub').notNullable(); // unique URL slug for edbook.in/<stub> (e.g. org_name with words joined by _)
    table.jsonb('banner_images').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of image URLs
    table.jsonb('album_images').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of image URLs
    table.jsonb('announcements').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of announcement strings
    table.jsonb('contact_details').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of { whatsapp_contact, phone_number, email }
    table.jsonb('social_media').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of social media links (facebook, linkedin, instagram)
    table.jsonb('content_text').nullable(); // formatted rich-text content shown on the org page
    table.jsonb('featuring_faculty').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of { teacher_id, name, detail, image }
    table.text('google_location').nullable(); // Google Maps URL or embed link
    table.jsonb('branches').notNullable().defaultTo(knex.raw("'[]'::jsonb")); // array of { branch_id, address }
    table.jsonb('address').nullable(); // organisation address
    table.integer('status').notNullable().defaultTo(1); // INACTIVE: 0, ACTIVE: 1, DELETED: 2
    table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());

    table.unique(['org_id'], {
      indexName: 'org_page_active_org_unique',
      predicate: knex.queryBuilder().whereRaw('status = 1'),
    });
    table.unique(['stub'], {
      indexName: 'org_page_active_stub_unique',
      predicate: knex.queryBuilder().whereRaw('status = 1'),
    });
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('org_page_table');
}
