import type { Knex } from 'knex';
import { randomUUID } from 'crypto';

const STUDY_MATERIAL_PERMISSIONS = [
  'create_study_material',
  'view_study_material',
  'update_study_material',
];

export async function up(knex: Knex): Promise<void> {
  const hasDetail = await knex.schema.hasColumn('study_material_table', 'detail');
  if (!hasDetail) {
    await knex.schema.alterTable('study_material_table', (table) => {
      table.string('detail').nullable();
    });
  }

  for (const permission of STUDY_MATERIAL_PERMISSIONS) {
    await knex('permissions_table')
      .insert({ id: randomUUID(), permission })
      .onConflict('permission')
      .ignore();
  }

  const permissions = await knex('permissions_table')
    .whereIn('permission', STUDY_MATERIAL_PERMISSIONS)
    .select('id');

  const teacherRole = await knex('roles_table').where({ role_name: 'teacher' }).first('id');
  if (teacherRole) {
    for (const perm of permissions) {
      await knex('role_permissions_table')
        .insert({ id: randomUUID(), role_id: teacherRole.id, permission_id: perm.id })
        .onConflict(['role_id', 'permission_id'])
        .ignore();
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex('permissions_table').whereIn('permission', STUDY_MATERIAL_PERMISSIONS).del();
}
