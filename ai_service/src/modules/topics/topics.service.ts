import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Models } from '../providers/models';
import { TopicsRepository, type Topic } from './topics.repository';

@Injectable()
export class TopicsService {
  constructor(
    private readonly repo: TopicsRepository,
    private readonly models: Models,
  ) {}

  list(
    org: string,
    limit: number,
    offset: number,
    parent?: string,
    documentId?: string,
  ): Promise<Topic[]> {
    return this.repo.list(org, limit, offset, parent, documentId);
  }

  async get(org: string, id: string): Promise<Topic> {
    const row = await this.repo.findById(org, id);
    if (!row) throw new NotFoundException();
    return row;
  }

  async search(org: string, name: string, limit: number): Promise<Topic[]> {
    const exact = await this.repo.searchExact(org, name, limit);
    if (exact.length) return exact;
    const vector = await this.models.embed('embedding', name);
    return this.repo.searchSemantic(org, vector, limit);
  }

  async identify(org: string, content: string): Promise<string[]> {
    const result = await this.models.structured(
      'topicExtraction',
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
        const existing = await this.repo.findExactChild(org, parentId, name);
        if (existing) {
          parent = existing.id;
          topicIds.add(parent);
          continue;
        }
        const vector = await this.models.embed('embedding', name);
        const similar = await this.repo.findSimilarChild(org, parentId, vector);
        if (similar) {
          const check = await this.models.structured(
            'topicMatch',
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
        parent = await this.repo.createIfNotExists(parentId, name, vector);
        topicIds.add(parent);
      }
    }
    return [...topicIds];
  }
}
