import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { mapWithConcurrency } from '../common/concurrency';
import { Models, type Embedding } from '../providers/models';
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

function normalizedTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 0),
  );
}

function tokenJaccard(a: string, b: string): number {
  const setA = normalizedTokens(a);
  const setB = normalizedTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

interface WaveCandidate {
  item: NormalizedQuestionCandidate;
  groupChunks: Chunk[];
  model: string;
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
    await this.repo.materials(a.organisationId, g.documentIds, g.topicIds);
    if (g.idempotencyKey) {
      const existing = await this.repo.existingRequest(a, g);
      if (existing) return { jobId: existing };
    }
    const questions = await this.repo.reusable(a.organisationId, g);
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

  private async validateBatchSupported(
    items: Array<{
      index: number;
      question: string;
      answer: string;
      passages: string[];
    }>,
  ): Promise<Set<number>> {
    if (!items.length) return new Set<number>();
    const slices: Array<typeof items> = [];
    for (
      let offset = 0;
      offset < items.length;
      offset += config.AI_VALIDATION_BATCH_SIZE
    ) {
      slices.push(
        items.slice(offset, offset + config.AI_VALIDATION_BATCH_SIZE),
      );
    }
    const valid = new Set<number>();
    const results = await mapWithConcurrency(
      slices,
      config.AI_LLM_CONCURRENCY,
      async (slice) => {
        const check = await this.models.structured(
          'questionValidation',
          {
            instruction:
              'For each item, verify that the entire item is safe, age-appropriate educational material. When passages are supplied, also require that they fully support the answer. Return {"results":[{"index":number,"supported":boolean}]}.',
            data: JSON.stringify(slice),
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

  async generate(job: Job, lease: string): Promise<Record<string, unknown>> {
    const totalStart = performance.now();
    let retrievalMs = 0;
    let validationMs = 0;
    let embeddingMs = 0;
    let duplicateCheckMs = 0;
    let inferenceMs = 0;
    let dbMs = 0;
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
        : await this.repo.topicNamesByIds(org, documentTopicIds);

    const previous = readProgress(job.result);
    const existingStems = new Set<string>();
    const existingHashes = new Set<string>();
    const checkpointIds = [...previous.reusedIds, ...previous.generatedIds];
    if (checkpointIds.length) {
      const restored = await this.repo.reusable(
        org,
        g,
        checkpointIds,
        previous.generatedIds,
      );
      const available = new Set(restored.map((q) => q.id));
      for (const q of restored) existingStems.add(q.question);
      previous.reusedIds = previous.reusedIds.filter((id) => available.has(id));
      previous.generatedIds = previous.generatedIds.filter((id) =>
        available.has(id),
      );
    }
    const reused = new Set(previous.reusedIds);
    const ids = new Set([...previous.generatedIds, ...reused]);
    for (const q of await this.repo.reusable(org, g)) {
      if (ids.size >= g.count) break;
      if (!ids.has(q.id)) {
        existingStems.add(q.question);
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

    const subject = [
      ...resolvedTopics.map((t) => t.name),
      g.questionType,
      g.gradeLevel,
      g.difficulty,
    ].join(' ');
    const retrievalStart = performance.now();
    const chunks: Chunk[] = g.documentIds.length
      ? typeof this.repo.documentChunks === 'function'
        ? await this.repo.documentChunks(org, g.documentIds)
        : await this.repo.chunks(
            org,
            g.documentIds,
            subject,
            await this.models.embed('embedding', subject),
          )
      : [];
    retrievalMs += performance.now() - retrievalStart;

    const sourceGroups: SourceGroup[] =
      g.documentIds.length > 0
        ? buildSourceGroups(chunks, g.questionType, config.AI_SOURCE_GROUP_SIZE)
        : [{ id: 'G0', chunks: [], documentIds: [], pages: [] }];

    if (g.documentIds.length && (!chunks.length || !sourceGroups.length)) {
      rejections.insufficientContent += 1;
      return {
        ...job.result,
        rejections,
        partialCompletionReason: 'No source passages available',
      };
    }

    if (
      g.documentIds.length > 0 &&
      ids.size < g.count &&
      allowedTopicIds.length > 0
    ) {
      const crossStart = performance.now();
      const candidates = await this.repo.crossDocumentCandidates(
        org,
        g,
        allowedTopicIds,
        [...ids],
        g.count - ids.size,
      );
      dbMs += performance.now() - crossStart;
      for (const documentId of new Set(chunks.map((c) => c.document_id))) {
        const remaining = candidates.filter((q) => !ids.has(q.id));
        if (!remaining.length) break;
        const cited = chunks
          .filter((c) => c.document_id === documentId)
          .slice(0, 3);
        const passages = cited.map((c) => c.content);
        const valStart = performance.now();
        const supportedIndices = await this.validateBatchSupported(
          remaining.map((c, index) => ({
            index,
            question: c.question,
            answer: c.answer,
            passages,
          })),
        );
        validationMs += performance.now() - valStart;
        const toMap = remaining.filter((_, index) =>
          supportedIndices.has(index),
        );
        if (toMap.length > 0) {
          const saveStart = performance.now();
          await this.repo.saveCrossDocumentMappings(job, lease, toMap, cited);
          for (const q of toMap) {
            ids.add(q.id);
            reused.add(q.id);
            existingStems.add(q.question);
          }
          await checkpoint();
          dbMs += performance.now() - saveStart;
        }
      }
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
      const imageChunk = groupChunks.find((c) => c.metadata.imageKey);
      const imageKey = imageChunk?.metadata.imageKey;
      if (!imageKey) return [];
      let bytes = imageCache.get(imageKey);
      if (!bytes) {
        bytes = await this.storage.bytes(imageKey);
        imageCache.set(imageKey, bytes);
      }
      return [bytes];
    };

    const jsonSchema = getQuestionTypeJsonSchema(g.questionType);
    let batchSize = Math.min(
      g.count - ids.size,
      config.AI_GENERATION_BATCH_SIZE,
    );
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
        const variation = calls + offset;
        return { group, count, variation };
      });
      calls += waveTasks.length;

      const waveGenStart = performance.now();
      const waveResults = await mapWithConcurrency(
        waveTasks,
        config.AI_GENERATION_CONCURRENCY,
        async (task) => {
          const chunkAliasToId = new Map<string, string>();
          const compactSources = task.group.chunks.map((c, idx) => {
            const compactId = `C${idx + 1}`;
            chunkAliasToId.set(compactId, c.id);
            chunkAliasToId.set(compactId.toLowerCase(), c.id);
            chunkAliasToId.set(c.id, c.id);
            return { id: compactId, page: c.page_number, text: c.content };
          });

          try {
            const visual = await loadGroupImages(task.group.chunks);
            const batch = await this.models.structured(
              'questionGeneration',
              {
                instruction: getQuestionTypeInstruction(
                  g.questionType,
                  task.count,
                  compactSources.length > 0,
                ),
                data: JSON.stringify({
                  filters: g,
                  topics: compactTopics,
                  sources: compactSources,
                  previouslySelected: [...existingStems]
                    .slice(-20)
                    .map((text) => text?.slice(0, 200)),
                  variation: task.variation,
                }),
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
              const parsed = parseAndNormalizeCandidate(
                rawItem,
                g.questionType,
                chunkAliasToId,
                topicAliasToId,
                allowedTopicIds,
                task.group.chunks.length > 0,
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
          const nextBatchSize = Math.max(1, Math.floor(batchSize / 2));
          this.log.warn({
            event: 'question_generation_batch_shrunk',
            jobId: job.id,
            previousBatchSize: batchSize,
            nextBatchSize,
            reason,
          });
          batchSize = nextBatchSize;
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

      const checks = waveCandidates.flatMap((candidate, questionIndex) => {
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
      });

      const valStart = performance.now();
      const supported = await this.validateBatchSupported(
        checks.map((check, index) => ({ ...check, index })),
      );
      validationMs += performance.now() - valStart;

      const supportedEntries: Array<{
        q: NormalizedQuestionCandidate;
        sources: Chunk[];
        hash: string;
        model: string;
      }> = [];

      waveCandidates.forEach((candidate, i) => {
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
        const sources = candidate.groupChunks.filter(
          (c) =>
            candidate.item.chunkIds.includes(c.id) &&
            supportedDocs.has(c.document_id),
        );
        const hash = questionHash(
          candidate.item.question,
          candidate.item.answer,
          candidate.item.options,
        );
        supportedEntries.push({
          q: candidate.item,
          sources,
          hash,
          model: candidate.model,
        });
      });

      const seenWaveHashes = new Set<string>();
      const uniqueEntries = supportedEntries.filter((entry) => {
        if (seenWaveHashes.has(entry.hash) || existingHashes.has(entry.hash)) {
          rejections.duplicateQuestion += 1;
          return false;
        }
        seenWaveHashes.add(entry.hash);
        return true;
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
                vectorCosineDistance(vector.vector, prior.vector.vector) <
                  config.AI_SIMILARITY_DISTANCE &&
                tokenJaccard(q.question, prior.question) >= 0.78,
            )
          ) {
            rejections.duplicateQuestion += 1;
            continue;
          }
        }

        const effectiveTopics =
          q.topicIds.length > 0
            ? [...new Set(q.topicIds)]
            : allowedTopicIds.slice(0, 4);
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
    }

    const usage = getUsageSnapshot();
    this.log.log({
      event: 'question_generation_performance',
      jobId: job.id,
      organisationId: org,
      requestedCount: g.count,
      generatedCount: previous.generatedIds.length,
      reusedCount: reused.size,
      totalAvailable: ids.size,
      totalMs: Math.round(performance.now() - totalStart),
      retrievalMs: Math.round(retrievalMs),
      validationMs: Math.round(validationMs),
      embeddingMs: Math.round(embeddingMs),
      duplicateCheckMs: Math.round(duplicateCheckMs),
      inferenceMs: Math.round(inferenceMs),
      dbMs: Math.round(dbMs),
      rejections,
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
