import { Injectable } from '@nestjs/common';
import { equivalentCandidate } from './equivalent-candidate';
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

  async findByHashes(
    org: string,
    g: Generation,
    hashes: string[],
  ): Promise<Map<string, string>> {
    if (typeof this.repo.findByHashes === 'function') {
      return this.repo.findByHashes(org, g, hashes);
    }
    const entries = await Promise.all(
      [...new Set(hashes)].map(
        async (hash) =>
          [hash, await this.repo.findByHash(org, g, hash)] as const,
      ),
    );
    const map = new Map<string, string>();
    for (const [hash, id] of entries) {
      if (id) map.set(hash, id);
    }
    return map;
  }

  async equivalent(
    org: string,
    g: Generation,
    question: string,
    answer: string,
    options: string[],
    vector: Embedding,
  ): Promise<{ id?: string; reviewedHashes: string[] }> {
    const candidates = await this.repo.findSemanticCandidates(org, g, vector);
    const id = await equivalentCandidate(
      this.models,
      { question, answer, options },
      candidates,
    );
    return { id, reviewedHashes: candidates.map((c) => c.content_hash) };
  }
}
