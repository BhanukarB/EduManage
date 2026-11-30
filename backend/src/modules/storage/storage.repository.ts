import { Injectable } from '@nestjs/common';
import knexConnection from '../../db/connector/knex';

@Injectable()
export class StorageRepository {
  async findOrganisationScope(orgId: string): Promise<{ id: string; logo: string | null } | undefined> {
    return knexConnection('organisations').where({ id: orgId }).first('id', 'logo');
  }

  async findBranchScope(branchId: string): Promise<{ id: string; orgId: string; images: string[] } | undefined> {
    return knexConnection('branches').where({ id: branchId }).first('id', 'org_id as orgId', 'images');
  }

  async findUserScope(userId: string): Promise<{ id: string; orgId: string | null; images: string[] } | undefined> {
    return knexConnection('users_table').where({ id: userId }).first('id', 'org_id as orgId', 'images');
  }

  async isKeyReferenced(objectKey: string): Promise<boolean> {
    const [orgRef, branchRef, userRef] = await Promise.all([
      knexConnection('organisations')
        .where({ logo: objectKey })
        .orWhereRaw('? = ANY(images)', [objectKey])
        .first('id'),
      knexConnection('branches').whereRaw('? = ANY(images)', [objectKey]).first('id'),
      knexConnection('users_table').whereRaw('? = ANY(images)', [objectKey]).first('id'),
    ]);
    return Boolean(orgRef || branchRef || userRef);
  }
}
