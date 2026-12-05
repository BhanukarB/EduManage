import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../common/database';
import { config } from '../common/config';
import { Models } from '../providers/models';
import {
  questionTypeToCode,
  type Generation,
  type Question,
} from '../common/contracts';
@Injectable()
export class Duplicates {
  constructor(
    private readonly db: Database,
    private readonly models: Models,
  ) {}
  async equivalent(
    org: string,
    g: Generation,
    question: string,
    answer: string,
    options: string[],
    hash: string,
    vector: string,
  ): Promise<string | undefined> {
    const candidates = await this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .select('id', 'question', 'answer', 'options', 'content_hash')
        .where({
          question_type: questionTypeToCode(g.questionType),
          language: g.language,
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          verification_status: 1,
        })
        .where((q) =>
          q
            .where('content_hash', hash)
            .orWhereRaw('embedding <=> ?::vector < ?', [
              vector,
              config.AI_SIMILARITY_DISTANCE,
            ]),
        )
        .orderByRaw('(content_hash=?) DESC, embedding <=> ?::vector', [
          hash,
          vector,
        ])
        .limit(3),
    );
    for (const candidate of candidates) {
      if (candidate.content_hash === hash) return candidate.id;
      const check = await this.models.structured(
        {
          instruction:
            'Compare both questions, answers and answer options. Are the educational task, facts, correct answer and scope equivalent? Similar wording alone is insufficient. Return {"equivalent":boolean}.',
          data: JSON.stringify({
            candidate: {
              question: candidate.question,
              answer: candidate.answer,
              options: candidate.options,
            },
            proposed: { question, answer, options },
          }),
        },
        z.strictObject({ equivalent: z.boolean() }),
      );
      if (check.value.equivalent) return candidate.id;
    }
  }
}
