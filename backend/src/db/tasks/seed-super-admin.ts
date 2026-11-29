import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import knex, { type Knex } from 'knex';
import { isEmail } from 'class-validator';
import { PermissionEnum } from '../../utils/constants/permissions';
import { RoleType } from '../../utils/enums/roleType';

class SeedError extends Error {}
const roleName = 'super_admin';
const permissions = [...new Set(Object.values(PermissionEnum))];

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new SeedError(`Missing ${name}.`);
  return value;
}

interface UserRow {
  id: string;
  org_id: string | null;
  password_hash: string | null;
}

async function seed(trx: Knex.Transaction, database: string, email: string, password: string): Promise<void> {
  const target = await trx.raw<{ rows: { name: string }[] }>('select current_database() as name');
  if (target.rows[0]?.name !== database) throw new SeedError('Connected database differs from confirmed target.');

  // Email has no unique index. Serialize the inspection and inserts with ordinary application writes.
  await trx.raw("set local lock_timeout = '5s'");
  await trx.raw('lock table roles_table, users_table, user_roles_table, permissions_table, role_permissions_table in share row exclusive mode');
  const roles = await trx('roles_table').whereRaw('lower(role_name) = ?', [roleName]).select('id', 'role_name', 'role_type');
  const users: UserRow[] = await trx('users_table').whereRaw('lower(email_id) = ?', [email]).select('id', 'org_id', 'password_hash');
  const role = roles[0];
  const user = users[0];
  if (roles.length > 1 || (role && (role.role_name !== roleName || role.role_type !== RoleType.GLOBAL))) {
    throw new SeedError('Conflicting administrator role. Inspect the existing role before retrying.');
  }

  const roleId: string = role?.id ?? randomUUID();
  const userId = user?.id ?? randomUUID();
  const grants = await trx('user_roles_table').where({ role_id: roleId }).orWhere({ user_id: userId })
    .select('role_id', 'user_id', 'org_id', 'branch_id', 'is_active', 'is_deleted');
  const existingGrant = grants.length === 1 && grants.every(g => g.role_id === roleId && g.user_id === userId &&
    g.org_id === null && g.branch_id === null && g.is_active && !g.is_deleted);
  if ((grants.length && !existingGrant) || users.length > 1 ||
      (user && (!existingGrant || user.org_id || !user.password_hash || !await bcrypt.compare(password, user.password_hash)))) {
    throw new SeedError('Existing account or role assignments conflict with this initial bootstrap. No existing user will be promoted.');
  }

  const existingMappings = await trx('role_permissions_table as rp').join('permissions_table as p', 'p.id', 'rp.permission_id')
    .where('rp.role_id', roleId).pluck('p.permission');
  console.log(`Confirmed database ${database}. Found ${roles.length} matching role(s), ${users.length} user(s), ${grants.length} assignment(s), and ${existingMappings.length} mapped permission(s).`);

  if (!role) await trx('roles_table').insert({ id: roleId, role_name: roleName, role_type: RoleType.GLOBAL });
  if (!user) await trx('users_table').insert({ id: userId, email_id: email, first_name: 'Super', last_name: 'Admin',
    password_hash: await bcrypt.hash(password, 10), org_id: null });
  await trx('permissions_table').insert(permissions.map(permission => ({ id: randomUUID(), permission }))).onConflict('permission').ignore();
  const ids: string[] = await trx('permissions_table').whereIn('permission', permissions).pluck('id');
  await trx('role_permissions_table').insert(ids.map(permission_id => ({ id: randomUUID(), role_id: roleId, permission_id })))
    .onConflict(['role_id', 'permission_id']).ignore();
  if (!existingGrant) await trx('user_roles_table').insert({ id: randomUUID(), user_id: userId, role_id: roleId, org_id: null, branch_id: null });

  const verified = await trx('users_table as u').join('user_roles_table as ur', 'ur.user_id', 'u.id')
    .join('roles_table as r', 'r.id', 'ur.role_id')
    .where({ 'u.id': userId, 'r.role_name': roleName, 'r.role_type': RoleType.GLOBAL, 'ur.is_active': true, 'ur.is_deleted': false })
    .whereNull('u.org_id').whereNull('ur.org_id').whereNull('ur.branch_id').first('u.password_hash');
  const mapped = await trx('role_permissions_table').where({ role_id: roleId }).whereIn('permission_id', ids).pluck('permission_id');
  if (new Set(mapped).size !== permissions.length || !verified || !await bcrypt.compare(password, verified.password_hash)) {
    throw new SeedError('Administrator verification failed.');
  }
}

async function main(): Promise<void> {
  const [database, connectHost, connectPort] = process.argv.slice(2);
  if (!database || database !== required('DB_NAME')) throw new SeedError('Pass the expected DB_NAME as the first argument.');
  const host = required('DB_HOST');
  const port = Number(connectPort ?? required('DB_PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new SeedError('Invalid connection port.');
  const email = required('SUPER_ADMIN_EMAIL').trim().toLowerCase();
  const password = required('SUPER_ADMIN_PASSWORD');
  if (!isEmail(email) || Buffer.byteLength(password) > 72) throw new SeedError('Invalid email or password exceeds bcrypt’s 72-byte limit.');
  const db = knex({ client: 'pg', connection: {
    host: connectHost ?? host, port, database, user: required('DB_USER'), password: required('DB_PASSWORD'),
    ssl: { rejectUnauthorized: true, servername: process.env.DB_TLS_SERVERNAME || host },
    connectionTimeoutMillis: 7000,
  }, pool: { min: 0, max: 1 } });
  try {
    await db.transaction(trx => seed(trx, database, email, password));
    console.log(`Committed and verified global super_admin with ${permissions.length} application permissions.`);
  } finally {
    await db.destroy();
  }
}

void main().catch((error: unknown) => {
  // Driver errors can include query bindings or row contents.
  console.error(error instanceof SeedError ? error.message : 'Seed failed. Check tunnel, TLS trust, credentials, schema and database write access.');
  process.exitCode = 1;
});
