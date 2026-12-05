import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../common/database';
import { Models } from '../providers/models';
interface Topic {
  id: string;
  name: string;
  parent_id: string | null;
  aliases: string[];
  description: string | null;
}
@Injectable()
export class TopicsService {
  constructor(
    private readonly db: Database,
    private readonly models: Models,
  ) {}
  list(
    org: string,
    limit: number,
    offset: number,
    parent?: string,
  ): Promise<Topic[]> {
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
  async get(org: string, id: string): Promise<Topic> {
    const row = await this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .where({ id })
        .first('id', 'name', 'parent_id', 'aliases', 'description'),
    );
    if (!row) throw new NotFoundException();
    return row;
  }
  async search(org: string, name: string, limit: number): Promise<Topic[]> {
    const exact = await this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .whereRaw(
          'lower(name)=lower(?) OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?))',
          [name, name],
        )
        .limit(limit),
    );
    if (exact.length) return exact;
    const vector = JSON.stringify(await this.models.embed(name));
    return this.db.tenant(org, (trx) =>
      trx<Topic>('ai.topics')
        .select('id', 'name', 'parent_id', 'aliases', 'description')
        .whereNotNull('embedding')
        .orderByRaw('embedding <=> ?::vector', [vector])
        .limit(limit),
    );
  }
  async identify(org: string, content: string): Promise<string[]> {
    const result = await this.models.structured(
      {
        instruction:
          'Return JSON {"paths":[["Subject","Topic","Subtopic"]]}. Use at most four canonical general educational topic paths. Exclude people, private names and document titles.',
        data: content,
      },
      z.strictObject({
        paths: z
          .array(z.array(z.string().trim().min(1).max(100)).min(1).max(6))
          .max(4),
      }),
    );
    const topicIds = new Set<string>();
    for (const path of result.value.paths) {
      let parent: string | null = null;
      for (const name of path) {
        const parentId: string | null = parent;
        const existing: Pick<Topic, 'id'> | undefined = await this.db.tenant(
          org,
          (trx) =>
            trx<Topic>('ai.topics')
              .where({ parent_id: parentId })
              .whereRaw(
                '(lower(btrim(name))=lower(?) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aliases) a WHERE lower(a)=lower(?)))',
                [name, name],
              )
              .first('id'),
        );
        if (existing) {
          parent = existing.id;
          topicIds.add(parent);
          continue;
        }
        const vector = JSON.stringify(await this.models.embed(name));
        const similar: Pick<Topic, 'id' | 'name'> | undefined =
          await this.db.tenant(org, (trx) =>
            trx<Topic>('ai.topics')
              .where({ parent_id: parentId })
              .whereRaw('embedding <=> ?::vector < 0.15', [vector])
              .orderByRaw('embedding <=> ?::vector', [vector])
              .first('id', 'name'),
          );
        if (similar) {
          const check = await this.models.structured(
            {
              instruction:
                'Are these educational topics equivalent in meaning and scope? Return {"equivalent":boolean}.',
              data: JSON.stringify([name, similar.name]),
            },
            z.strictObject({ equivalent: z.boolean() }),
          );
          if (check.value.equivalent) {
            parent = similar.id;
            topicIds.add(parent);
            continue;
          }
        }
        parent = await this.db.write<string>(async (trx): Promise<string> => {
          await trx('ai.topics')
            .insert({
              id: randomUUID(),
              parent_id: parentId,
              name,
              embedding: vector,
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
        topicIds.add(parent);
      }
    }
    return [...topicIds];
  }
}
