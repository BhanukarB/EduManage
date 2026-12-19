import { z } from 'zod';
import type { QuestionTypeName } from '../common/contracts';
import type { JsonSchemaSpec } from '../providers/models';

export interface NormalizedQuestionCandidate {
  question: string;
  answer: string;
  explanation: string;
  options: string[];
  correctOptions: string[];
  chunkIds: string[];
  topicIds: string[];
}

export interface RejectionCounters {
  invalidSchema: number;
  invalidSource: number;
  duplicateQuestion: number;
  unsupportedAnswer: number;
  insufficientContent: number;
}

export function emptyRejectionCounters(): RejectionCounters {
  return {
    invalidSchema: 0,
    invalidSource: 0,
    duplicateQuestion: 0,
    unsupportedAnswer: 0,
    insufficientContent: 0,
  };
}

const rawItemSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  answer: z
    .union([z.string(), z.boolean(), z.number()])
    .optional()
    .transform((v) =>
      v === undefined ? undefined : String(v).trim().slice(0, 4000),
    ),
  explanation: z
    .string()
    .max(4000)
    .nullish()
    .transform((v) => (v ?? '').trim()),
  options: z.array(z.string().trim().min(1).max(500)).max(12).optional(),
  correctIndex: z.number().int().min(0).max(11).optional(),
  correctIndices: z.array(z.number().int().min(0).max(11)).max(12).optional(),
  correctOptions: z.array(z.string().trim()).max(12).optional(),
  sources: z.array(z.string().trim().min(1)).max(8).optional(),
  chunkIds: z.array(z.string().trim().min(1)).max(8).optional(),
  topicIds: z.array(z.string().trim().min(1)).max(20).optional(),
});

export const batchEnvelopeSchema = z.object({
  questions: z.array(z.unknown()),
});

export function getQuestionTypeInstruction(
  questionType: QuestionTypeName,
  count: number,
  hasSources: boolean,
  topicCount = 0,
): string {
  const citeHint = hasSources
    ? 'Cite only supporting short source IDs (e.g. "C1") in "sources".'
    : 'Use empty array [] for "sources".';
  const topicHint =
    topicCount > 1
      ? ' Set "topicIds" to only the genuinely relevant short topic IDs (e.g. ["T1"]).'
      : '';
  const topicField = topicCount > 1 ? ',"topicIds":string[]' : '';

  switch (questionType) {
    case 'mcq':
      return (
        `Generate up to ${count} distinct multiple-choice questions matching the filters. ` +
        `${citeHint}${topicHint} ` +
        `Return {"questions":[{"question":string,"options":string[],"correctIndex":number,"explanation":string,"sources":string[]${topicField}}]}. ` +
        'correctIndex must be the 0-based index of the single correct option in options.'
      );
    case 'multiple-select':
      return (
        `Generate up to ${count} distinct multiple-select questions matching the filters. ` +
        `${citeHint}${topicHint} ` +
        `Return {"questions":[{"question":string,"options":string[],"correctIndices":number[],"explanation":string,"sources":string[]${topicField}}]}. ` +
        'correctIndices must contain the 0-based indices of all correct options.'
      );
    case 'true-false':
      return (
        `Generate up to ${count} distinct true/false questions matching the filters. ` +
        `${citeHint}${topicHint} ` +
        `Return {"questions":[{"question":string,"answer":"True"|"False","explanation":string,"sources":string[]${topicField}}]}.`
      );
    default:
      return (
        `Generate up to ${count} distinct ${questionType} educational questions matching the filters. ` +
        `${citeHint}${topicHint} ` +
        `Return {"questions":[{"question":string,"answer":string,"explanation":string,"sources":string[]${topicField}}]}.`
      );
  }
}

export function getQuestionTypeJsonSchema(
  questionType: QuestionTypeName,
  topicCount = 0,
): JsonSchemaSpec {
  const includeTopics = topicCount > 1;
  const baseProps: Record<string, unknown> = {
    question: { type: 'string' },
    explanation: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
    ...(includeTopics
      ? { topicIds: { type: 'array', items: { type: 'string' } } }
      : {}),
  };

  let itemProperties: Record<string, unknown>;
  let required: string[];

  switch (questionType) {
    case 'mcq':
      itemProperties = {
        ...baseProps,
        options: { type: 'array', items: { type: 'string' }, minItems: 2 },
        correctIndex: { type: 'integer', minimum: 0 },
      };
      required = [
        'question',
        'options',
        'correctIndex',
        'explanation',
        'sources',
        ...(includeTopics ? ['topicIds'] : []),
      ];
      break;
    case 'multiple-select':
      itemProperties = {
        ...baseProps,
        options: { type: 'array', items: { type: 'string' }, minItems: 2 },
        correctIndices: {
          type: 'array',
          items: { type: 'integer', minimum: 0 },
          minItems: 1,
        },
      };
      required = [
        'question',
        'options',
        'correctIndices',
        'explanation',
        'sources',
        ...(includeTopics ? ['topicIds'] : []),
      ];
      break;
    case 'true-false':
      itemProperties = {
        ...baseProps,
        answer: { type: 'string', enum: ['True', 'False'] },
      };
      required = [
        'question',
        'answer',
        'explanation',
        'sources',
        ...(includeTopics ? ['topicIds'] : []),
      ];
      break;
    default:
      itemProperties = {
        ...baseProps,
        answer: { type: 'string' },
      };
      required = [
        'question',
        'answer',
        'explanation',
        'sources',
        ...(includeTopics ? ['topicIds'] : []),
      ];
      break;
  }

  return {
    name: `question_generation_${questionType.replace(/[^a-z0-9]/gi, '_')}`,
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['questions'],
      properties: {
        questions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required,
            properties: itemProperties,
          },
        },
      },
    },
  };
}

export type CandidateParseResult =
  | { ok: true; item: NormalizedQuestionCandidate }
  | { ok: false; reason: 'invalidSchema' | 'invalidSource' };

export function parseAndNormalizeCandidate(
  rawItem: unknown,
  questionType: QuestionTypeName,
  chunkAliasToId: Map<string, string>,
  topicAliasToId: Map<string, string>,
  allowedTopicIds: string[],
  requireSources: boolean,
  requireExplicitTopics: boolean,
): CandidateParseResult {
  void requireExplicitTopics;
  const parsed = rawItemSchema.safeParse(rawItem);
  if (!parsed.success) {
    return { ok: false, reason: 'invalidSchema' };
  }

  const d = parsed.data;
  const rawSources = d.sources ?? d.chunkIds ?? [];
  const mappedChunkIds: string[] = [];
  for (const ref of rawSources) {
    const resolved =
      chunkAliasToId.get(ref) ?? chunkAliasToId.get(ref.toLowerCase());
    if (!resolved) {
      return { ok: false, reason: 'invalidSource' };
    }
    if (!mappedChunkIds.includes(resolved)) {
      mappedChunkIds.push(resolved);
    }
  }
  if (requireSources && mappedChunkIds.length === 0) {
    return { ok: false, reason: 'invalidSource' };
  }

  const mappedTopicIds: string[] = [];
  if (d.topicIds) {
    for (const ref of d.topicIds) {
      const resolved =
        topicAliasToId.get(ref) ?? topicAliasToId.get(ref.toLowerCase());
      if (!resolved) continue;
      if (allowedTopicIds.length > 0 && !allowedTopicIds.includes(resolved)) {
        continue;
      }
      if (!mappedTopicIds.includes(resolved)) {
        mappedTopicIds.push(resolved);
      }
    }
  }

  if (questionType === 'mcq') {
    const options = d.options ?? [];
    if (options.length < 2 || new Set(options).size !== options.length) {
      return { ok: false, reason: 'invalidSchema' };
    }
    let resolvedIndex = d.correctIndex;
    if (resolvedIndex === undefined && d.correctOptions?.length === 1) {
      const idx = options.indexOf(d.correctOptions[0]);
      if (idx >= 0) resolvedIndex = idx;
    }
    if (
      resolvedIndex === undefined ||
      resolvedIndex < 0 ||
      resolvedIndex >= options.length
    ) {
      return { ok: false, reason: 'invalidSchema' };
    }
    const derivedAnswer = options[resolvedIndex];
    if (d.answer !== undefined && d.answer !== derivedAnswer) {
      // Allow minor case/whitespace or trust correctIndex when explicitly provided
      if (d.correctIndex === undefined) {
        return { ok: false, reason: 'invalidSchema' };
      }
    }
    return {
      ok: true,
      item: {
        question: d.question,
        answer: derivedAnswer,
        explanation: d.explanation,
        options,
        correctOptions: [derivedAnswer],
        chunkIds: mappedChunkIds,
        topicIds: mappedTopicIds,
      },
    };
  }

  if (questionType === 'multiple-select') {
    const options = d.options ?? [];
    if (options.length < 2 || new Set(options).size !== options.length) {
      return { ok: false, reason: 'invalidSchema' };
    }
    let correctOptions: string[];
    if (d.correctIndices && d.correctIndices.length > 0) {
      const uniqueIndices = [...new Set(d.correctIndices)];
      if (uniqueIndices.some((idx) => idx < 0 || idx >= options.length)) {
        return { ok: false, reason: 'invalidSchema' };
      }
      correctOptions = uniqueIndices.map((idx) => options[idx]);
    } else if (d.correctOptions && d.correctOptions.length > 0) {
      const unique = [...new Set(d.correctOptions)];
      if (
        unique.length !== d.correctOptions.length ||
        unique.some((v) => !options.includes(v))
      ) {
        return { ok: false, reason: 'invalidSchema' };
      }
      correctOptions = unique;
    } else {
      return { ok: false, reason: 'invalidSchema' };
    }
    return {
      ok: true,
      item: {
        question: d.question,
        answer:
          d.answer && d.answer.length > 0
            ? d.answer
            : correctOptions.join(', '),
        explanation: d.explanation,
        options,
        correctOptions,
        chunkIds: mappedChunkIds,
        topicIds: mappedTopicIds,
      },
    };
  }

  // Non-choice question types
  if ((d.options?.length ?? 0) > 0 || (d.correctOptions?.length ?? 0) > 0) {
    return { ok: false, reason: 'invalidSchema' };
  }
  if (!d.answer || d.answer.length === 0) {
    return { ok: false, reason: 'invalidSchema' };
  }
  if (questionType === 'true-false' && !/^(true|false)$/i.test(d.answer)) {
    return { ok: false, reason: 'invalidSchema' };
  }

  return {
    ok: true,
    item: {
      question: d.question,
      answer: d.answer,
      explanation: d.explanation,
      options: [],
      correctOptions: [],
      chunkIds: mappedChunkIds,
      topicIds: mappedTopicIds,
    },
  };
}
