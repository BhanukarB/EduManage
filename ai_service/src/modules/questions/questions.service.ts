import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { mapWithConcurrency } from '../common/concurrency';
import { Models, SYSTEM_PROMPT, type Embedding } from '../providers/models';
import { InferenceFailureException } from '../providers/model-router';
import { getUsageSnapshot } from '../providers/usage';
import { config } from '../common/config';
import {
  QuestionsRepository,
  questionHash,
  readProgress,
  progress,
} from './questions.repository';
import { Duplicates } from './duplicates';
import { JobsService } from '../jobs/jobs.service';
import {
  generation,
  type Job,
  type Generation,
  type QuestionDto,
  type Chunk,
} from '../common/contracts';
import type { Actor } from '../common/context';
import { Storage } from '../documents/storage';
import { buildSourceGroups, type SourceGroup } from './source-groups';
import {
  attributeTopics,
  buildGenerationPayload,
  buildValidationPayload,
  computeInitialBatchSize,
  estimateTextTokens,
  hasDifferentNumbers,
  nextAdaptiveBatchSize,
  normalizeContentText,
  selectRecentStems,
  sliceValidationItems,
  tokenJaccardSimilarity,
  trimOversizedChunk,
  type ValidationInputItem,
} from './context-optimizer';
import {
  batchEnvelopeSchema,
  emptyRejectionCounters,
  getQuestionTypeInstruction,
  getQuestionTypeJsonSchema,
  parseAndNormalizeCandidate,
  type NormalizedQuestionCandidate,
  type RejectionCounters,
} from './question-schemas';

function isRecoverableOutputFailure(error: unknown): boolean {
  if (error instanceof InferenceFailureException) {
    return (
      error.reason === 'truncated' ||
      error.reason === 'invalid_output' ||
      error.reason === 'response'
    );
  }
  return (
    error instanceof BadGatewayException &&
    /truncated|invalid output|response/i.test(error.message)
  );
}

function vectorCosineDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 2;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 2;
  return 1 - dot / denom;
}

interface WaveCandidate {
  item: NormalizedQuestionCandidate;
  groupChunks: Chunk[];
  model: string;
}

interface ValidationMetrics {
  uniqueSources: number;
  bytesSent: number;
}

@Injectable()
export class QuestionsService {
  private readonly log = new Logger('QuestionsService');

  constructor(
    private readonly duplicates: Duplicates,
    private readonly repo: QuestionsRepository,
    private readonly models: Models,
    private readonly storage: Storage,
    private readonly jobs?: JobsService,
  ) {}

  async request(
    a: Actor,
    g: Generation,
  ): Promise<{ questions: QuestionDto[] } | { jobId: string }> {
    const { topicNames } = await this.repo.materials(
      a.organisationId,
      g.documentIds,
      g.topicIds,
    );
    if (g.idempotencyKey) {
      const existing = await this.repo.existingRequest(a, g);
      if (existing) return { jobId: existing };
    }
    const questions = await this.groundedReusable(
      a.organisationId,
      g,
      topicNames,
    );
    if (questions.length === g.count) {
      return { questions };
    }
    if (this.jobs) {
      await this.jobs.checkOrgDailyBudget(a.organisationId);
    }
    return {
      jobId: await this.repo.enqueue(
        a,
        g,
        questions.map((q) => q.id),
      ),
    };
  }

  private async groundedReusable(
    org: string,
    g: Generation,
    topics: string[],
    checkpointIds?: string[],
    generatedIds?: string[],
    allowedDocumentIds?: string[],
  ): Promise<QuestionDto[]> {
    const rows = await this.repo.reusable(
      org,
      g,
      checkpointIds,
      generatedIds,
      allowedDocumentIds,
    );
    if (!g.documentIds.length) return rows;
    const accepted = new Set<string>();
    for (const doc of g.documentIds) {
      const pending = rows.filter(
        (q) =>
          !accepted.has(q.id) &&
          q.answer &&
          q.sources.some((s) => s.documentId === doc),
      );
      const checks = await mapWithConcurrency(
        pending,
        config.AI_DB_CONCURRENCY,
        async (q, index) => ({
          ...q,
          index,
          answer: q.answer!,
          explanation: q.explanation ?? undefined,
          options: q.options ?? undefined,
          passages: (
            await this.repo.findRelevantChunksForQuestion(
              org,
              doc,
              q.id,
              q.question + ' ' + q.answer,
            )
          )
            .map((c) => c.content)
            .filter((p) => p.trim()),
        }),
      );
      const supported = await this.validateBatchSupported(
        checks.filter((c) => c.passages.length),
        undefined,
        topics,
      );
      for (const index of supported) accepted.add(pending[index].id);
    }
    return rows.filter((q) => accepted.has(q.id));
  }

  private async validateBatchSupported(
    items: ValidationInputItem[],
    metrics?: ValidationMetrics,
    topics: string[] = [],
  ): Promise<Set<number>> {
    if (!items.length) return new Set<number>();
    const slices = sliceValidationItems(
      items,
      config.AI_VALIDATION_BATCH_SIZE,
      config.AI_VALIDATION_MAX_TOKENS,
    );
    const valid = new Set<number>();
    const results = await mapWithConcurrency(
      slices,
      config.AI_LLM_CONCURRENCY,
      async (slice) => {
        const payload = buildValidationPayload(slice);
        const data = JSON.stringify(payload);
        if (metrics) {
          metrics.uniqueSources += payload.sources.length;
          metrics.bytesSent += Buffer.byteLength(data, 'utf8');
        }
        const check = await this.models.structured(
          'questionValidation',
          {
            instruction:
              'For each item, verify that the entire item is safe, age-appropriate educational material. Resolve each item\'s "sourceIds" against the shared "sources" list; when sourceIds is non-empty, require that those passages support the question premises, correct answer and every factual claim in the explanation. When sourceIds is empty, verify factual accuracy and safety without claiming document grounding. Return {"results":[{"index":number,"supported":boolean}]}.' +
              (topics.length
                ? ' Also require each question to assess one of these selected topics: ' +
                  JSON.stringify(topics)
                : ''),
            data,
          },
          z.strictObject({
            results: z.array(
              z.strictObject({
                index: z.number().int(),
                supported: z.boolean(),
              }),
            ),
          }),
        );
        return { slice, results: check.value.results };
      },
    );
    for (const { slice, results: sliceResults } of results) {
      for (const r of sliceResults) {
        if (r.supported && slice.some((item) => item.index === r.index)) {
          valid.add(r.index);
        }
      }
    }
    return valid;
  }

  private isNearDuplicateStem(
    question: string,
    answer: string,
    known: Iterable<{ question: string; answer?: string }>,
    stemThreshold = 0.9,
  ): boolean {
    const normQ = normalizeContentText(question);
    const normA = normalizeContentText(answer);
    for (const existing of known) {
      if (!existing.question) continue;
      if (normalizeContentText(existing.question) === normQ) return true;
      // Distinct numerical problems (e.g. different masses/angles/equations)
      // must never be falsely rejected as duplicates by stem similarity alone.
      if (hasDifferentNumbers(question, existing.question)) continue;
      const sim = tokenJaccardSimilarity(question, existing.question);
      if (sim >= stemThreshold) return true;
      if (
        sim >= 0.78 &&
        existing.answer &&
        normalizeContentText(existing.answer) === normA
      ) {
        return true;
      }
    }
    return false;
  }

  async generate(job: Job, lease: string): Promise<Record<string, unknown>> {
    const totalStart = performance.now();
    let retrievalMs = 0;
    let validationMs = 0;
    let embeddingMs = 0;
    let duplicateCheckMs = 0;
    let inferenceMs = 0;
    let dbMs = 0;
    let preValidationDupSkips = 0;
    let promptBytesSent = 0;
    let groundedCount = 0;
    let topicOnlyCount = 0;
    let reusedCrossDocCount = 0;
    const validationMetrics: ValidationMetrics = {
      uniqueSources: 0,
      bytesSent: 0,
    };
    const rejections: RejectionCounters = emptyRejectionCounters();

    const g = generation.parse(job.configuration.generation);
    const org = job.organisation_id;
    const { topicNames, documentTopicIds } = await this.repo.materials(
      org,
      g.documentIds,
      g.topicIds,
    );

    const allowedTopicIds = g.topicIds.length ? g.topicIds : documentTopicIds;
    const resolvedTopics =
      g.topicIds.length > 0
        ? g.topicIds.map((id, idx) => ({ id, name: topicNames[idx] }))
        : typeof this.repo.topicNamesByIds === 'function'
          ? await this.repo.topicNamesByIds(org, documentTopicIds)
          : [];

    const allowedDocumentIds = Array.isArray(
      job.configuration?.allowedDocumentIds,
    )
      ? (job.configuration.allowedDocumentIds as unknown[]).filter(
          (id): id is string => typeof id === 'string',
        )
      : undefined;

    const previous = readProgress(job.result);
    const existingStems = new Set<string>();
    const existingHashes = new Set<string>();
    const checkpointIds = [...previous.reusedIds, ...previous.generatedIds];
    if (checkpointIds.length) {
      const restored = await this.groundedReusable(
        org,
        g,
        topicNames,
        checkpointIds,
        previous.generatedIds,
        allowedDocumentIds,
      );
      const available = new Set(restored.map((q) => q.id));
      for (const q of restored) {
        existingStems.add(q.question);
        if (q.answer) {
          existingHashes.add(
            questionHash(q.question, q.answer, q.options ?? []),
          );
        }
      }
      previous.reusedIds = previous.reusedIds.filter((id) => available.has(id));
      previous.generatedIds = previous.generatedIds.filter((id) =>
        available.has(id),
      );
    }
    const reused = new Set(previous.reusedIds);
    const ids = new Set([...previous.generatedIds, ...reused]);
    for (const q of await this.groundedReusable(
      org,
      g,
      topicNames,
      undefined,
      [],
      allowedDocumentIds,
    )) {
      if (ids.size >= g.count) break;
      if (!ids.has(q.id)) {
        existingStems.add(q.question);
        if (q.answer) {
          existingHashes.add(
            questionHash(q.question, q.answer, q.options ?? []),
          );
        }
        ids.add(q.id);
        reused.add(q.id);
      }
    }
    const checkpoint = async (): Promise<void> => {
      job.result = progress(g.count, [...reused], previous.generatedIds);
      await this.repo.checkpoint(job, lease, job.result);
    };
    await checkpoint();
    if (ids.size === g.count) return job.result!;

    const isTopicOnly = g.documentIds.length === 0;
    const subjectParts = resolvedTopics.map((t) => t.name).filter(Boolean);
    if (g.questionType === 'numerical') {
      subjectParts.push('equation formula calculation');
    } else if (g.questionType === 'diagram-based') {
      subjectParts.push('diagram figure graph');
    }
    const subject =
      subjectParts.length > 0
        ? subjectParts.join(' ')
        : [g.questionType, g.gradeLevel, g.difficulty].join(' ');

    const hasUnifiedRetriever = typeof this.repo.retrieveChunks === 'function';
    const isMultiTopicDocRequest =
      hasUnifiedRetriever && !isTopicOnly && resolvedTopics.length > 1;
    const needsQueryVector =
      typeof this.models.embed === 'function' &&
      ((hasUnifiedRetriever && (g.topicIds.length > 0 || isTopicOnly)) ||
        (!hasUnifiedRetriever &&
          g.documentIds.length > 0 &&
          typeof this.repo.documentChunks !== 'function'));

    let queryVector: Embedding | undefined;
    let topicQueries:
      Array<{ topicId: string; text: string; vector: Embedding }> | undefined;

    if (needsQueryVector) {
      const embedStart = performance.now();
      if (isMultiTopicDocRequest && g.topicIds.length > 1) {
        // Embed combined query + individual topic queries in ONE batched call
        const texts = [
          subject,
          ...resolvedTopics.map((t) =>
            [
              t.name,
              g.questionType === 'numerical'
                ? 'equation formula'
                : g.questionType === 'diagram-based'
                  ? 'diagram figure'
                  : '',
            ]
              .filter(Boolean)
              .join(' '),
          ),
        ];
        const vectors =
          typeof this.models.embedBatch === 'function'
            ? await this.models.embedBatch('embedding', texts)
            : await mapWithConcurrency(
                texts,
                config.AI_EMBED_CONCURRENCY,
                (txt) => this.models.embed('embedding', txt),
              );
        queryVector = vectors[0];
        topicQueries = resolvedTopics.map((t, idx) => ({
          topicId: t.id,
          text: texts[idx + 1],
          vector: vectors[idx + 1],
        }));
      } else {
        queryVector = await this.models.embed('embedding', subject);
      }
      embeddingMs += performance.now() - embedStart;
    }

    const retrievalStart = performance.now();
    const chunks: Chunk[] = hasUnifiedRetriever
      ? await this.repo.retrieveChunks(org, {
          documentIds: g.documentIds,
          topicIds: g.topicIds,
          queryText: subject,
          queryVector,
          topicQueries,
          questionType: g.questionType,
          requestedCount: g.count - ids.size,
          allowedDocumentIds,
        })
      : g.documentIds.length > 0
        ? typeof this.repo.documentChunks === 'function'
          ? await this.repo.documentChunks(org, g.documentIds)
          : await this.repo.chunks(
              org,
              g.documentIds,
              subject,
              queryVector ?? (await this.models.embed('embedding', subject)),
            )
        : [];
    retrievalMs += performance.now() - retrievalStart;

    // Use 'relevance' only when upstream hybrid semantic retrieval actually ran;
    // keep 'coverage' when whole-document or fallback documentChunks() was used.
    const usedSemanticRetrieval =
      g.topicIds.length > 0 &&
      (hasUnifiedRetriever ||
        (g.documentIds.length > 0 &&
          typeof this.repo.documentChunks !== 'function'));
    const promptCeiling = Math.min(
      config.AI_SOURCE_GROUP_MAX_TOKENS,
      config.AI_INPUT_TOKENS,
    );
    const sourceTokenBudget = Math.max(
      256,
      promptCeiling - config.AI_PROMPT_OVERHEAD_TOKENS,
    );
    const sourceGroups: SourceGroup[] =
      chunks.length > 0
        ? buildSourceGroups(
            chunks,
            g.questionType,
            config.AI_SOURCE_GROUP_SIZE,
            {
              maxTokens: sourceTokenBudget,
              deduplicate: true,
              stripOverlap: true,
              prioritizeQuestionType: true,
              balanceDocuments: true,
              mode: usedSemanticRetrieval ? 'relevance' : 'coverage',
            },
          )
        : [{ id: 'G0', chunks: [], documentIds: [], pages: [] }];
    const deduplicatedChunksCount =
      chunks.length -
      sourceGroups.reduce((acc, grp) => acc + grp.chunks.length, 0);

    if (g.documentIds.length > 0 && (!chunks.length || !sourceGroups.length)) {
      rejections.insufficientContent += 1;
      return {
        ...job.result,
        rejections,
        partialCompletionReason: 'No source passages available',
      };
    }

    // Cross-document / similar-document question reuse validated against
    // the MOST RELEVANT passages per candidate (not the document's first 3 chunks).
    if (
      g.documentIds.length > 0 &&
      ids.size < g.count &&
      (allowedTopicIds.length > 0 || queryVector !== undefined) &&
      typeof this.repo.crossDocumentCandidates === 'function'
    ) {
      const crossStart = performance.now();
      const candidates = await this.repo.crossDocumentCandidates(
        org,
        g,
        allowedTopicIds,
        [...ids],
        g.count - ids.size,
        queryVector,
      );
      dbMs += performance.now() - crossStart;

      const uniqueDocIds = [
        ...new Set(chunks.map((c) => c.document_id)),
      ].filter((id) => g.documentIds.includes(id));
      for (const documentId of uniqueDocIds) {
        const remaining = candidates.filter((q) => !ids.has(q.id));
        if (!remaining.length || ids.size >= g.count) break;
        const candidateMatches = await mapWithConcurrency(
          remaining,
          config.AI_DB_CONCURRENCY,
          async (c, index) => {
            const relevant = await this.repo.findRelevantChunksForQuestion(
              org,
              documentId,
              c.id,
              c.question + ' ' + c.answer,
              3,
            );
            return {
              index,
              candidate: c,
              cited: relevant,
              passages: relevant
                .map((ch) => ch.content)
                .filter((p) => p.trim()),
            };
          },
        );
        const withEvidence = candidateMatches.filter(
          (m) => m.passages.length > 0,
        );
        if (!withEvidence.length) continue;

        const valStart = performance.now();
        const supportedIndices = await this.validateBatchSupported(
          withEvidence.map((m) => ({
            index: m.index,
            question: m.candidate.question,
            answer: m.candidate.answer,
            explanation: m.candidate.explanation ?? undefined,
            options: m.candidate.options ?? undefined,
            correctOptions: z
              .array(z.string())
              .catch([])
              .parse(m.candidate.metadata?.correctOptions),
            grade: g.gradeLevel,
            passages: m.passages,
          })),
          validationMetrics,
          topicNames,
        );
        validationMs += performance.now() - valStart;

        const accepted = withEvidence.filter((m) =>
          supportedIndices.has(m.index),
        );
        if (accepted.length > 0) {
          // Group by exact cited chunk set so each mapped question records its real supporting chunks
          const byChunkSet = new Map<
            string,
            { cited: Chunk[]; questions: typeof remaining }
          >();
          for (const match of accepted.slice(0, g.count - ids.size)) {
            if (ids.size >= g.count) break;
            const key = match.cited
              .map((c) => c.id)
              .sort()
              .join(',');
            const bucket = byChunkSet.get(key);
            if (bucket) {
              bucket.questions.push(match.candidate);
            } else {
              byChunkSet.set(key, {
                cited: match.cited,
                questions: [match.candidate],
              });
            }
          }

          const saveStart = performance.now();
          for (const { cited, questions: toMap } of byChunkSet.values()) {
            await this.repo.saveCrossDocumentMappings(
              job,
              lease,
              toMap,
              cited,
              allowedDocumentIds,
            );
            for (const q of toMap) {
              if (!ids.has(q.id)) {
                ids.add(q.id);
                reused.add(q.id);
                reusedCrossDocCount += 1;
                existingStems.add(q.question);
                existingHashes.add(
                  questionHash(q.question, q.answer, q.options ?? []),
                );
              }
            }
          }
          await checkpoint();
          dbMs += performance.now() - saveStart;
        }
      }
    }

    if (ids.size >= g.count) {
      return {
        ...job.result,
        questionIds: [...ids],
        rejections,
      };
    }

    const topicAliasToId = new Map<string, string>();
    const compactTopics = resolvedTopics.map((t, idx) => {
      const compactId = `T${idx + 1}`;
      topicAliasToId.set(compactId, t.id);
      topicAliasToId.set(compactId.toLowerCase(), t.id);
      topicAliasToId.set(t.id, t.id);
      return { id: compactId, name: t.name };
    });

    const imageCache = new Map<string, Uint8Array>();
    const loadGroupImages = async (
      groupChunks: Chunk[],
    ): Promise<Uint8Array[]> => {
      if (g.questionType !== 'diagram-based') return [];
      // Strictly verify imageKey belongs to its own chunk document to prevent cross-source leakage
      const imageChunk = groupChunks.find(
        (c) =>
          c.metadata.imageKey &&
          c.metadata.imageKey.startsWith(`images/${c.document_id}/`),
      );
      const imageKey = imageChunk?.metadata.imageKey;
      if (!imageKey) return [];
      let bytes = imageCache.get(imageKey);
      if (!bytes) {
        bytes = await this.storage.bytes(imageKey);
        imageCache.set(imageKey, bytes);
      }
      return [bytes];
    };

    const adaptiveEnabled = config.AI_ADAPTIVE_BATCHING === 'true';
    const jsonSchema = getQuestionTypeJsonSchema(
      g.questionType,
      resolvedTopics.length,
    );
    let batchSize = computeInitialBatchSize({
      questionType: g.questionType,
      needed: g.count - ids.size,
      baseBatchSize: config.AI_GENERATION_BATCH_SIZE,
      mcqBatchSize: config.AI_GENERATION_MCQ_BATCH_SIZE,
      adaptiveEnabled,
    });
    const batchSizeHistory: number[] = [batchSize];

    const maxCalls = Math.max(
      g.count + 4,
      g.count * config.AI_GENERATION_CANDIDATE_MULTIPLIER,
      sourceGroups.length,
    );
    let calls = 0;
    let nextGroupCursor = 0;
    let stalled = 0;
    let singleItemFailures = 0;
    const acceptedInJob: Array<{
      question: string;
      answer: string;
      vector?: Embedding;
    }> = [];

    while (ids.size < g.count && calls < maxCalls) {
      const hasUnusedGroups = nextGroupCursor < sourceGroups.length;
      if (!hasUnusedGroups && stalled >= 2) {
        break;
      }

      const before = ids.size;
      const needed = g.count - ids.size;
      const availableUnused = Math.max(
        0,
        sourceGroups.length - nextGroupCursor,
      );
      const batchesNeeded = Math.max(
        1,
        Math.ceil(needed / Math.max(1, batchSize)),
      );
      const waveCount =
        availableUnused > 0
          ? Math.min(
              config.AI_GENERATION_CONCURRENCY,
              availableUnused,
              batchesNeeded,
              maxCalls - calls,
            )
          : 1;

      const waveTasks = Array.from({ length: waveCount }, (_, offset) => {
        const groupIdx =
          nextGroupCursor < sourceGroups.length
            ? nextGroupCursor++
            : (calls + offset) % sourceGroups.length;
        const group = sourceGroups[groupIdx];
        const remainingForWave = Math.max(1, needed - offset * batchSize);
        const count = Math.min(batchSize, remainingForWave);
        return { group, count };
      });
      calls += waveTasks.length;

      const waveGenStart = performance.now();
      const waveResults = await mapWithConcurrency(
        waveTasks,
        config.AI_GENERATION_CONCURRENCY,
        async (task) => {
          const chunkAliasToId = new Map<string, string>();
          const instruction =
            (g.topicIds.length
              ? 'Only generate questions that assess a selected topic. '
              : '') +
            getQuestionTypeInstruction(
              g.questionType,
              task.count,
              task.group.chunks.length > 0,
              resolvedTopics.length,
            );
          const groupText = task.group.chunks.map((c) => c.content).join(' ');
          const avoidStems = selectRecentStems(
            existingStems,
            groupText,
            config.AI_AVOID_STEMS_LIMIT,
            140,
          );
          // Enforce total prompt budget including actual system prompt, instruction, topics, and avoid stems.
          const basePayload = buildGenerationPayload({
            generation: g,
            topics: compactTopics,
            sources: [],
            avoidStems,
          });
          const actualOverhead = estimateTextTokens(
            SYSTEM_PROMPT +
              ' ' +
              instruction +
              '\n' +
              JSON.stringify(basePayload),
          );
          const remainingSourceBudget = Math.max(
            64,
            Math.min(
              config.AI_SOURCE_GROUP_MAX_TOKENS,
              config.AI_INPUT_TOKENS,
            ) - actualOverhead,
          );
          const perChunkCap = Math.max(
            64,
            Math.floor(
              remainingSourceBudget / Math.max(1, task.group.chunks.length),
            ),
          );
          let usedSourceTokens = 0;
          const compactSources: Array<{
            id: string;
            page: number;
            text: string;
          }> = [];
          for (let idx = 0; idx < task.group.chunks.length; idx++) {
            const c = task.group.chunks[idx];
            const fitted = trimOversizedChunk(
              c,
              Math.min(
                perChunkCap,
                Math.max(64, remainingSourceBudget - usedSourceTokens),
              ),
            );
            const tok = estimateTextTokens(fitted.content);
            if (
              compactSources.length > 0 &&
              usedSourceTokens + tok > remainingSourceBudget
            ) {
              break;
            }
            const compactId = `C${compactSources.length + 1}`;
            chunkAliasToId.set(compactId, c.id);
            chunkAliasToId.set(compactId.toLowerCase(), c.id);
            chunkAliasToId.set(c.id, c.id);
            compactSources.push({
              id: compactId,
              page: c.page_number,
              text: fitted.content,
            });
            usedSourceTokens += tok;
          }
          const payload = buildGenerationPayload({
            generation: g,
            topics: compactTopics,
            sources: compactSources,
            avoidStems,
          });
          const data = JSON.stringify(payload);
          promptBytesSent += Buffer.byteLength(data, 'utf8');

          try {
            const visual = await loadGroupImages(task.group.chunks);
            const batch = await this.models.structured(
              'questionGeneration',
              {
                instruction,
                data,
                images: visual,
                jsonSchema,
              },
              batchEnvelopeSchema,
              jsonSchema,
            );

            if (batch.value.questions.length === 0) {
              rejections.insufficientContent += 1;
              return {
                ok: false as const,
                empty: true,
                candidates: [] as WaveCandidate[],
              };
            }

            const candidates: WaveCandidate[] = [];
            for (const rawItem of batch.value.questions.slice(0, task.count)) {
              // For topic-only requests with optional supporting chunks, allow
              // ungrounded candidates to pass parsing cleanly so they can be
              // validated & saved as topic-generated (never falsely claiming grounding).
              const parsed = parseAndNormalizeCandidate(
                rawItem,
                g.questionType,
                chunkAliasToId,
                topicAliasToId,
                allowedTopicIds,
                !isTopicOnly && task.group.chunks.length > 0,
                g.topicIds.length > 0,
              );
              if (!parsed.ok) {
                rejections[parsed.reason] += 1;
                continue;
              }
              candidates.push({
                item: parsed.item,
                groupChunks: task.group.chunks,
                model: batch.model,
              });
            }

            if (candidates.length === 0) {
              return {
                ok: false as const,
                recoverableError: new InferenceFailureException(
                  'invalid_output',
                  'Inference failed: invalid output',
                ),
                candidates: [] as WaveCandidate[],
              };
            }

            return {
              ok: true as const,
              candidates,
            };
          } catch (error) {
            if (!isRecoverableOutputFailure(error)) throw error;
            rejections.invalidSchema += 1;
            return {
              ok: false as const,
              recoverableError: error,
              candidates: [] as WaveCandidate[],
            };
          }
        },
      );
      inferenceMs += performance.now() - waveGenStart;

      const waveCandidates = waveResults.flatMap((r) => r.candidates);
      const recoverableErrors = waveResults
        .map((r) => ('recoverableError' in r ? r.recoverableError : undefined))
        .filter((e): e is unknown => Boolean(e));

      if (waveCandidates.length === 0 && recoverableErrors.length > 0) {
        const firstError = recoverableErrors[0];
        const reason =
          firstError instanceof InferenceFailureException
            ? firstError.reason
            : 'invalid_output';
        if (batchSize > 1) {
          const nextBatchSize = nextAdaptiveBatchSize({
            current: batchSize,
            questionType: g.questionType,
            needed: g.count - ids.size,
            succeeded: false,
            maxMcqBatchSize: config.AI_GENERATION_MCQ_BATCH_SIZE,
            adaptiveEnabled,
            hadTruncationOrInvalid: true,
          });
          this.log.warn({
            event: 'question_generation_batch_shrunk',
            jobId: job.id,
            previousBatchSize: batchSize,
            nextBatchSize,
            reason,
          });
          batchSize = nextBatchSize;
          batchSizeHistory.push(batchSize);
          continue;
        }
        singleItemFailures++;
        if (nextGroupCursor < sourceGroups.length) {
          this.log.warn({
            event: 'question_generation_group_retry',
            jobId: job.id,
            attempt: singleItemFailures,
            remainingGroups: sourceGroups.length - nextGroupCursor,
            reason,
          });
          continue;
        }
        if (singleItemFailures < 2) {
          this.log.warn({
            event: 'question_generation_single_item_retry',
            jobId: job.id,
            attempt: singleItemFailures,
            reason,
          });
          continue;
        }
        if (ids.size > 0) {
          this.log.warn({
            event: 'question_generation_partial_stop',
            jobId: job.id,
            generatedCount: previous.generatedIds.length,
            totalAvailable: ids.size,
            requestedCount: g.count,
            reason,
          });
          return {
            ...job.result,
            questionIds: [...ids],
            rejections,
            partialCompletionReason:
              'Model output remained invalid after reducing batch size',
          };
        }
        throw firstError;
      }

      if (waveCandidates.length > 0) {
        singleItemFailures = 0;
      }

      if (waveCandidates.length === 0) {
        stalled = before === ids.size ? stalled + 1 : 0;
        continue;
      }

      // Inexpensive duplicate checks BEFORE costly LLM validation
      // (never bypasses mandatory grounding or safety checks for accepted items).
      const seenPreValHashes = new Set<string>();
      const knownPreValEntries: Array<{ question: string; answer?: string }> = [
        ...acceptedInJob.map((a) => ({
          question: a.question,
          answer: a.answer,
        })),
        ...[...existingStems].map((stem) => ({ question: stem })),
      ];
      const keptPreValEntries: Array<{ question: string; answer: string }> = [];
      const preFilteredCandidates: Array<{
        candidate: WaveCandidate;
        hash: string;
      }> = [];
      for (const candidate of waveCandidates) {
        const hash = questionHash(
          candidate.item.question,
          candidate.item.answer,
          candidate.item.options,
        );
        if (seenPreValHashes.has(hash) || existingHashes.has(hash)) {
          rejections.duplicateQuestion += 1;
          preValidationDupSkips += 1;
          continue;
        }
        if (
          this.isNearDuplicateStem(
            candidate.item.question,
            candidate.item.answer,
            knownPreValEntries,
          ) ||
          this.isNearDuplicateStem(
            candidate.item.question,
            candidate.item.answer,
            keptPreValEntries,
          )
        ) {
          rejections.duplicateQuestion += 1;
          preValidationDupSkips += 1;
          continue;
        }
        seenPreValHashes.add(hash);
        keptPreValEntries.push({
          question: candidate.item.question,
          answer: candidate.item.answer,
        });
        preFilteredCandidates.push({ candidate, hash });
      }

      if (preFilteredCandidates.length === 0) {
        stalled = before === ids.size ? stalled + 1 : 0;
        continue;
      }

      const checks = preFilteredCandidates.flatMap(
        ({ candidate }, questionIndex) => {
          const q = candidate.item;
          const cited = candidate.groupChunks.filter((c) =>
            q.chunkIds.includes(c.id),
          );
          const documents = cited.length
            ? [...new Set(cited.map((c) => c.document_id))]
            : [null];
          return documents.map((documentId) => ({
            questionIndex,
            documentId,
            question: q.question,
            answer: q.answer,
            explanation: q.explanation,
            options: q.options,
            correctOptions: q.correctOptions,
            grade: g.gradeLevel,
            passages: cited
              .filter((c) => c.document_id === documentId)
              .map((c) => c.content),
          }));
        },
      );

      const valStart = performance.now();
      const supported = await this.validateBatchSupported(
        checks.map((check, index) => ({
          index,
          question: check.question,
          answer: check.answer,
          explanation: check.explanation,
          options: check.options,
          correctOptions: check.correctOptions,
          grade: check.grade,
          passages: check.passages,
        })),
        validationMetrics,
        topicNames,
      );
      validationMs += performance.now() - valStart;

      const uniqueEntries: Array<{
        q: NormalizedQuestionCandidate;
        sources: Chunk[];
        hash: string;
        model: string;
        groupChunks: Chunk[];
      }> = [];

      preFilteredCandidates.forEach(({ candidate, hash }, i) => {
        const supportedDocs = new Set(
          checks
            .filter(
              (check, index) =>
                check.questionIndex === i && supported.has(index),
            )
            .map((check) => check.documentId),
        );
        if (!supportedDocs.size) {
          rejections.unsupportedAnswer += 1;
          return;
        }
        // Only attach chunks whose document explicitly passed grounding validation
        const sources = candidate.groupChunks.filter(
          (c) =>
            candidate.item.chunkIds.includes(c.id) &&
            supportedDocs.has(c.document_id),
        );
        uniqueEntries.push({
          q: candidate.item,
          sources,
          hash,
          model: candidate.model,
          groupChunks: candidate.groupChunks,
        });
      });

      if (!uniqueEntries.length) {
        stalled = before === ids.size ? stalled + 1 : 0;
        continue;
      }

      const hashStart = performance.now();
      const hashes = uniqueEntries.map((e) => e.hash);
      const hashMatches =
        typeof this.duplicates.findByHashes === 'function'
          ? await this.duplicates.findByHashes(org, g, hashes)
          : new Map(
              (
                await Promise.all(
                  hashes.map(
                    async (hash) =>
                      [
                        hash,
                        await this.duplicates.findByHash(org, g, hash),
                      ] as const,
                  ),
                )
              ).filter((pair): pair is [string, string] => Boolean(pair[1])),
            );
      dbMs += performance.now() - hashStart;

      const needSemantic = uniqueEntries.filter(
        (e) => !hashMatches.has(e.hash),
      );
      const embedStart = performance.now();
      const embedTexts = needSemantic.map((e) =>
        [e.q.question, e.q.answer, ...e.q.options].join(' '),
      );
      const batchVectors =
        embedTexts.length === 0
          ? []
          : typeof this.models.embedBatch === 'function'
            ? await this.models.embedBatch('embedding', embedTexts)
            : await mapWithConcurrency(
                embedTexts,
                config.AI_EMBED_CONCURRENCY,
                (text) => this.models.embed('embedding', text),
              );
      embeddingMs += performance.now() - embedStart;

      const vectorByHash = new Map<string, Embedding>();
      needSemantic.forEach((entry, idx) => {
        vectorByHash.set(entry.hash, batchVectors[idx]);
      });

      const dupStart = performance.now();
      const semanticReviews = await mapWithConcurrency(
        needSemantic,
        config.AI_LLM_CONCURRENCY,
        async (entry) => {
          const vector = vectorByHash.get(entry.hash)!;
          const review = await this.duplicates.equivalent(
            org,
            g,
            entry.q.question,
            entry.q.answer,
            entry.q.options,
            vector,
          );
          return [entry.hash, review] as const;
        },
      );
      duplicateCheckMs += performance.now() - dupStart;
      const reviewByHash = new Map(semanticReviews);

      const persistStart = performance.now();
      for (const { q, sources, hash, model } of uniqueEntries) {
        if (ids.size >= g.count) break;
        const exactExistingId = hashMatches.get(hash);
        let equivalent = exactExistingId;
        let reviewedHashes: string[] = [];
        const vector = vectorByHash.get(hash);
        if (!equivalent) {
          const review = reviewByHash.get(hash);
          equivalent = review?.id;
          reviewedHashes = review?.reviewedHashes ?? [];
          if (equivalent && sources.length) {
            rejections.duplicateQuestion += 1;
            continue;
          }
          if (
            vector &&
            acceptedInJob.some(
              (prior) =>
                prior.vector &&
                !hasDifferentNumbers(q.question, prior.question) &&
                vectorCosineDistance(vector.vector, prior.vector.vector) <
                  config.AI_SIMILARITY_DISTANCE &&
                tokenJaccardSimilarity(q.question, prior.question) >= 0.78,
            )
          ) {
            rejections.duplicateQuestion += 1;
            continue;
          }
        }

        const effectiveTopics = attributeTopics({
          question: q.question,
          answer: q.answer,
          explanation: q.explanation,
          citedChunks: sources,
          resolvedTopics,
          explicitTopicIds: g.topicIds,
          llmTopicIds: q.topicIds,
        });
        const saved = await this.repo.saveGeneratedQuestion(
          job,
          lease,
          g,
          q,
          hash,
          vector,
          equivalent,
          model,
          effectiveTopics,
          sources,
          reviewedHashes,
        );
        if (saved) {
          ids.add(saved);
          if (sources.length > 0) {
            groundedCount += 1;
          } else {
            topicOnlyCount += 1;
          }
          if (!reused.has(saved) && !previous.generatedIds.includes(saved)) {
            previous.generatedIds.push(saved);
          }
          existingStems.add(q.question);
          existingHashes.add(hash);
          acceptedInJob.push({
            question: q.question,
            answer: q.answer,
            vector,
          });
        } else {
          rejections.duplicateQuestion += 1;
        }
      }
      dbMs += performance.now() - persistStart;
      stalled = before === ids.size ? stalled + 1 : 0;

      // Adapt batch size based on actual acceptance rate, truncation, and question complexity
      if (
        ids.size < g.count &&
        recoverableErrors.length === 0 &&
        waveCandidates.length > 0
      ) {
        const waveAccepted = ids.size - before;
        const acceptanceRate = waveAccepted / waveCandidates.length;
        const nextBatchSize = nextAdaptiveBatchSize({
          current: batchSize,
          questionType: g.questionType,
          needed: g.count - ids.size,
          succeeded: waveAccepted > 0,
          maxMcqBatchSize: Math.max(5, config.AI_GENERATION_MCQ_BATCH_SIZE),
          adaptiveEnabled,
          hadTruncationOrInvalid: false,
          acceptanceRate,
          minAcceptanceForScaleUp: config.AI_MIN_ACCEPTANCE_FOR_SCALE_UP,
        });
        if (nextBatchSize !== batchSize) {
          batchSize = nextBatchSize;
          batchSizeHistory.push(batchSize);
        }
      }
    }

    const usage = getUsageSnapshot();
    this.log.log({
      event: 'question_generation_performance',
      jobId: job.id,
      organisationId: org,
      requestedCount: g.count,
      generatedCount: previous.generatedIds.length,
      reusedCount: reused.size,
      reusedCrossDocCount,
      groundedCount,
      topicOnlyCount,
      totalAvailable: ids.size,
      totalMs: Math.round(performance.now() - totalStart),
      retrievalMs: Math.round(retrievalMs),
      validationMs: Math.round(validationMs),
      embeddingMs: Math.round(embeddingMs),
      duplicateCheckMs: Math.round(duplicateCheckMs),
      inferenceMs: Math.round(inferenceMs),
      dbMs: Math.round(dbMs),
      rejections,
      preValidationDupSkips,
      deduplicatedChunksCount,
      uniqueValidationSources: validationMetrics.uniqueSources,
      promptBytesSent,
      validationBytesSent: validationMetrics.bytesSent,
      batchSizeHistory,
      providerRequests: usage?.providerRequests ?? 0,
      embeddingRequests: usage?.embeddingRequests ?? 0,
      inferenceRequests: usage?.inferenceRequests ?? 0,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      estimatedUsd: usage?.estimatedUsd ?? 0,
    });

    return {
      ...job.result,
      questionIds: [...ids],
      rejections,
      ...(ids.size < g.count
        ? {
            partialCompletionReason:
              'Source material yielded fewer distinct validated questions',
          }
        : {}),
    };
  }
}
