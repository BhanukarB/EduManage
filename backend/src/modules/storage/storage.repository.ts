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

  async findReferencedKeys(keys: string[], gallery: boolean): Promise<Set<string>> {
    const query = knexConnection.select<{ key: string }[]>('key')
      .from(knexConnection.raw('unnest(?::text[]) AS candidates(key)', [keys]));
    if (gallery) {
      // Page JSON can store raw keys, public URLs and nested focal-point or faculty objects.
      query.whereExists(knexConnection('org_page_table as p').select('p.id')
        .whereRaw('strpos(to_jsonb(p)::text, candidates.key) > 0'));
    } else {
      query.whereExists(knexConnection('organisations').select('id')
        .whereRaw('logo = candidates.key OR candidates.key = ANY(images)'));
      for (const table of ['branches', 'users_table']) {
        query.orWhereExists(knexConnection(table).select('id').whereRaw('candidates.key = ANY(images)'));
      }
    }
    return new Set((await query).map(row => row.key));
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
