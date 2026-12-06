import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Database } from '../common/database';

export interface Topic {
  id: string;
  name: string;
  parent_id: string | null;
  aliases: string[];
  description: string | null;
}

@Injectable()
export class TopicsRepository {
  constructor(private readonly db: Database) {}

  list(org: string, limit: number, offset: number, parent?: string): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .modify((q) => {
          if (parent) q.where('parent_id', parent);
        })
        .orderBy(['name', 'id'])
        .limit(limit)
        .offset(offset),
    );
  }

  findById(org: string, id: string): Promise<Topic | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics').where({ id }).first('id', 'name', 'parent_id', 'aliases', 'description'),
    );
  }

  searchExact(org: string, name: string, limit: number): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .whereRaw('lower(name)=lower(?) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?))', [
          name,
          name,
        ])
        .limit(limit),
    );
  }

  searchSemantic(org: string, vector: string, limit: number): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .whereNotNull('embedding')
        .orderByRaw('embedding <=> ?::vector', [vector])
        .limit(limit),
    );
  }

  findExactChild(org: string, parentId: string | null, name: string): Promise<Pick<Topic, 'id'> | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .whereRaw('(lower(btrim(name))=lower(?) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?)))', [
          name,
          name,
        ])
        .first('id'),
    );
  }

  findSimilarChild(org: string, parentId: string | null, vector: string): Promise<Pick<Topic, 'id' | 'name'> | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .whereRaw('embedding <=> ?::vector < 0.15', [vector])
        .orderByRaw('embedding <=> ?::vector', [vector])
        .first('id', 'name'),
    );
  }

  createIfNotExists(parentId: string | null, name: string, vector: string): Promise<string> {
    return this.db.write<string>(async (trx): Promise<string> => {
      await trx('ai.topics').insert({ id: randomUUID(), parent_id: parentId, name, embedding: vector }).onConflict().ignore();
      const found = await trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .whereRaw('lower(btrim(name))=lower(?)', [name])
        .first('id');
      if (!found) throw new Error('Topic missing after insert');
      return found.id;
    });
  }
}
