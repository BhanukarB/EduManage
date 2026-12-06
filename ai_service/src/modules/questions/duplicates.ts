import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Models, type Embedding } from '../providers/models';
import { QuestionsRepository } from './questions.repository';
import type { Generation } from '../common/contracts';

@Injectable()
export class Duplicates {
  constructor(
    private readonly repo: QuestionsRepository,
    private readonly models: Models,
  ) {}

  findByHash(
    org: string,
    g: Generation,
    hash: string,
  ): Promise<string | undefined> {
    return this.repo.findByHash(org, g, hash);
  }

  async equivalent(
    org: string,
    g: Generation,
    question: string,
    answer: string,
    options: string[],
    hash: string,
    vector: Embedding,
  ): Promise<string | undefined> {
    const exactId = await this.repo.findByHash(org, g, hash);
    if (exactId) return exactId;

    const candidates = await this.repo.findSemanticCandidates(org, g, vector);
    if (!candidates.length) return undefined;

    const check = await this.models.structured(
      'duplicateCheck',
      {
        instruction:
          'Compare the proposed question/answer/options against each candidate. Return {"equivalentId":string|null} with the ID of the first truly equivalent candidate (same educational task, facts, correct answer and scope). Similar wording alone is insufficient.',
        data: JSON.stringify({
          proposed: { question, answer, options },
          candidates: candidates.map((c) => ({
            id: c.id,
            question: c.question,
            answer: c.answer,
            options: c.options,
          })),
        }),
      },
      z.strictObject({ equivalentId: z.string().nullable() }),
    );
    if (
      check.value.equivalentId &&
      candidates.some((c) => c.id === check.value.equivalentId)
    ) {
      return check.value.equivalentId;
    }
    return undefined;
  }
}
