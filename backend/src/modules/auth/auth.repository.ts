import { Injectable } from '@nestjs/common';
import knexConnection from '../../db/connector/knex';


@Injectable()
export class AuthRepository {
  async findUserByEmail(email: string): Promise<any | null> {
    const user = await knexConnection('users_table')
      .whereRaw('lower(email_id) = lower(?)', [email])
      .first({
        id: 'id',
        email: 'email_id',
        password: 'password_hash',
        orgId: 'org_id',
        refreshTokenHash: 'refresh_token_hash',
      });
    return user || null;
  }

  async getRoles(userId: string): Promise<any> {
    const [rows, profile] = await Promise.all([
      knexConnection('user_roles_table as ur')
        .join('roles_table as r', 'ur.role_id', 'r.id')
        .select('ur.role_id', 'r.role_name')
        .where('ur.is_active', true).where('ur.user_id', userId),
      knexConnection('users_table as u')
        .leftJoin('organisation_staff_table as s', 's.user_id', 'u.id')
        .where('u.id', userId)
        .first('u.org_id', 's.branch_id'),
    ]);
    const roles = rows.map(row => row.role_id);
    const roleNames = rows.map(row => row.role_name);
    const orgId = profile?.org_id ?? null;
    return { roles, roleNames, orgId, branchId: profile?.branch_id ?? null };
  }

  async updateRefreshToken(userId: string, refreshToken: string): Promise<void> {
    await knexConnection('users_table')
      .where({ id: userId })
      .update({ refresh_token_hash: refreshToken });
  }

  async findUserById(userId: string): Promise<any | null> {
    const user = await knexConnection('users_table')
      .where({ id: userId })
      .first({
        id: 'id',
        email: 'email_id',
        password: 'password_hash',
        orgId: 'org_id',
        refreshTokenHash: 'refresh_token_hash',
      });
    return user || null;
  }

  async createUserApiKey(user_id: number, org_id: number, prefix_key: string, suffix_key: string): Promise<any> {
    const result = await knexConnection.raw(
      `WITH deleted AS (DELETE FROM user_api_key WHERE user_id = ?)
       INSERT INTO user_api_key (user_id, org_id, prefix_key, suffix_key)
       VALUES (?, ?, ?, ?)
       RETURNING *`,
      [user_id, user_id, org_id, prefix_key, suffix_key],
    );
    return result.rows;
  }

  async getUserApiKeyByPrefix(prefix_key: string): Promise<any | null> {
    const userApiKey = await knexConnection('user_api_key').where('prefix_key', '=', prefix_key).first();
    return userApiKey || null;
  }

  // async getUserApiKeysByUserId(userId: number): Promise<any[]> {
  //   const userApiKeys = await knexConnection('user_api_key').where({ user_id: userId });
  //   return userApiKeys;
  // }

  async updateUserApiKey(data: {id : number, prefix_key ?: string, suffix_key ?: string, is_active ?: boolean }): Promise<void> {
    await knexConnection('user_api_key')
      .where({ id: data.id })
      .update(data);
  }

  async deleteUserApiKey(id: number): Promise<void> {
    await knexConnection('user_api_key')
      .where({ id })
      .del();
  }
}
