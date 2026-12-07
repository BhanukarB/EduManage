import { type Embedding } from '../providers/models';
import { cosineDistance, embeddingColumns } from '../common/embedding';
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

  list(
    org: string,
    limit: number,
    offset: number,
    parent?: string,
    documentId?: string,
  ): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .modify((q) => {
          if (documentId)
            q.whereIn(
              'id',
              trx('ai.documents')
                .where('id', documentId)
                .select(
                  trx.raw(
                    "jsonb_array_elements_text(metadata->'topicIds')::uuid",
                  ),
                ),
            );
          if (parent) q.where('parent_id', parent);
        })
        .orderBy(['name', 'id'])
        .limit(limit)
        .offset(offset),
    );
  }

  findById(org: string, id: string): Promise<Topic | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ id })
        .first('id', 'name', 'parent_id', 'aliases', 'description'),
    );
  }

  searchExact(org: string, name: string, limit: number): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .whereRaw(
          'lower(name)=lower(?) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?))',
          [name, name],
        )
        .limit(limit),
    );
  }

  searchSemantic(
    org: string,
    vector: Embedding,
    limit: number,
  ): Promise<Topic[]> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .where('embedding_space_id', vector.spaceId)
        .orderBy(cosineDistance(trx, vector))
        .limit(limit),
    );
  }

  findExactChild(
    org: string,
    parentId: string | null,
    name: string,
  ): Promise<Pick<Topic, 'id'> | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .whereRaw(
          '(lower(btrim(name))=lower(?) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?)))',
          [name, name],
        )
        .first('id'),
    );
  }

  findSimilarChild(
    org: string,
    parentId: string | null,
    vector: Embedding,
  ): Promise<Pick<Topic, 'id' | 'name'> | undefined> {
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .where('embedding_space_id', vector.spaceId)
        .whereRaw('? < 0.15', [cosineDistance(trx, vector)])
        .orderBy(cosineDistance(trx, vector))
        .first('id', 'name'),
    );
  }

  createIfNotExists(
    parentId: string | null,
    name: string,
    vector: Embedding,
  ): Promise<string> {
    return this.db.write<string>(async (trx): Promise<string> => {
      await trx('ai.topics')
        .insert({
          id: randomUUID(),
          parent_id: parentId,
          name,
          ...embeddingColumns(vector),
        })
        .onConflict()
        .ignore();
      const found = await trx<Topic>('ai.topics')
        .where({ parent_id: parentId })
        .whereRaw('lower(btrim(name))=lower(?)', [name])
        .first('id');
      if (!found) throw new Error('Topic missing after insert');
      return found.id;
    });
  }
}
