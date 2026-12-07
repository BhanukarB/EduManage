import { z } from 'zod';
import type { Models } from '../providers/models';
import type { Question } from '../common/contracts';
export async function equivalentCandidate(
  models: Models,
  proposed: Pick<Question, 'question' | 'answer' | 'options'>,
  candidates: Pick<Question, 'id' | 'question' | 'answer' | 'options'>[],
): Promise<string | undefined> {
  if (!candidates.length) return undefined;

  const check = await models.structured(
    'duplicateCheck',
    {
      instruction:
        'Compare the proposed question/answer/options against each candidate. Return {"equivalentId":string|null} with the ID of the first truly equivalent candidate (same educational task, facts, correct answer and scope). Similar wording alone is insufficient.',
      data: JSON.stringify({
        proposed,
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
