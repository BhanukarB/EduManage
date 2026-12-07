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

const itemSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  answer: z.string().trim().min(1).max(4000),
  explanation: z
    .string()
    .max(4000)
    .nullish()
    .transform((v) => v ?? ''),
  options: z.array(z.string().trim().min(1).max(500)).max(12).default([]),
  correctOptions: z.array(z.string().trim()).max(12).default([]),
  chunkIds: z.array(z.string().trim().min(1)).max(8).default([]),
  topicIds: z.array(z.string().trim().min(1)).max(20).default([]),
});

type ValidatedQuestionItem = z.infer<typeof itemSchema>;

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
      ? await this.repo.chunks(
          org,
          g.documentIds,
          subject,
          await this.models.embed('embedding', subject),
        )
      : [];
    retrievalMs += performance.now() - retrievalStart;
    if (g.documentIds.length && !chunks.length) {
      return {
        ...job.result,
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

    const imageChunk = chunks.find((c) => c.metadata.imageKey);
    const visual =
      imageChunk?.metadata.imageKey && g.questionType === 'diagram-based'
        ? [await this.storage.bytes(imageChunk.metadata.imageKey)]
        : [];

    const chunkAliasToId = new Map<string, string>();
    const compactSources = chunks.map((c, idx) => {
      const compactId = `C${idx + 1}`;
      chunkAliasToId.set(compactId, c.id);
      chunkAliasToId.set(compactId.toLowerCase(), c.id);
      chunkAliasToId.set(c.id, c.id);
      return { id: compactId, text: c.content };
    });

    const topicAliasToId = new Map<string, string>();
    const compactTopics = resolvedTopics.map((t, idx) => {
      const compactId = `T${idx + 1}`;
      topicAliasToId.set(compactId, t.id);
      topicAliasToId.set(compactId.toLowerCase(), t.id);
      topicAliasToId.set(t.id, t.id);
      return { id: compactId, name: t.name };
    });

    let batchSize = Math.min(
      g.count - ids.size,
      config.AI_GENERATION_BATCH_SIZE,
    );
    let singleItemFailures = 0;

    for (
      let calls = 0, stalled = 0;
      ids.size < g.count && stalled < 2 && calls < g.count + 4;
      calls++
    ) {
      const before = ids.size;
      const count = Math.min(g.count - ids.size, batchSize);
      const genStart = performance.now();
      let batchModel = '';
      const parsedItems: ValidatedQuestionItem[] = [];
      let rawCount = 0;
      try {
        const batch = await this.models.structured(
          'questionGeneration',
          {
            instruction:
              'Generate up to ' +
              count +
              ' distinct educational questions matching the filters. Cite only evidence supporting both question and answer using the short source IDs (e.g. "C1") and topic IDs (e.g. "T1"). Return {"questions":[{"question":string,"answer":string,"explanation":string,"options":string[],"correctOptions":string[],"chunkIds":string[],"topicIds":string[]}]}. Use empty arrays when inapplicable.',
            data: JSON.stringify({
              filters: g,
              topics: compactTopics,
              sources: compactSources,
              previouslySelected: [...existingStems]
                .slice(-20)
                .map((text) => text?.slice(0, 200)),
              variation: calls,
            }),
            images: visual,
          },
          z.object({ questions: z.array(z.unknown()) }),
        );
        inferenceMs += performance.now() - genStart;
        batchModel = batch.model;
        rawCount = batch.value.questions.length;
        if (rawCount === 0) break;

        for (const rawItem of batch.value.questions.slice(0, count)) {
          const parsed = itemSchema.safeParse(rawItem);
          if (!parsed.success) continue;
          const mappedChunkIds = [
            ...new Set(
              parsed.data.chunkIds
                .map(
                  (id) =>
                    chunkAliasToId.get(id) ??
                    chunkAliasToId.get(id.toLowerCase()),
                )
                .filter((id): id is string => Boolean(id)),
            ),
          ];
          const mappedTopicIds = [
            ...new Set(
              parsed.data.topicIds
                .map(
                  (id) =>
                    topicAliasToId.get(id) ??
                    topicAliasToId.get(id.toLowerCase()),
                )
                .filter((id): id is string => Boolean(id)),
            ),
          ];
          parsedItems.push({
            ...parsed.data,
            chunkIds: mappedChunkIds,
            topicIds: mappedTopicIds,
          });
        }

        if (parsedItems.length === 0) {
          throw new InferenceFailureException(
            'invalid_output',
            'Inference failed: invalid output',
          );
        }
        singleItemFailures = 0;
      } catch (error) {
        inferenceMs += performance.now() - genStart;
        if (!isRecoverableOutputFailure(error)) throw error;
        const reason =
          error instanceof InferenceFailureException
            ? error.reason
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
            generatedCount: ids.size,
            requestedCount: g.count,
            reason,
          });
          return {
            ...job.result,
            questionIds: [...ids],
            partialCompletionReason:
              'Model output remained invalid after reducing batch size',
          };
        }
        throw error;
      }

      const structural = parsedItems.filter((q) => {
        if (
          allowedTopicIds.length > 0 &&
          q.topicIds.some((id) => !allowedTopicIds.includes(id))
        )
          return false;
        if (g.topicIds.length > 0 && !q.topicIds.length) return false;
        const sources = chunks.filter((c) => q.chunkIds.includes(c.id));
        if (
          sources.length !== new Set(q.chunkIds).size ||
          (chunks.length && !sources.length)
        )
          return false;
        if (
          ['mcq', 'multiple-select'].includes(g.questionType) &&
          (q.options.length < 2 ||
            !q.correctOptions.length ||
            q.correctOptions.some((v) => !q.options.includes(v)) ||
            (g.questionType === 'mcq' && q.correctOptions.length !== 1))
        ) {
          return false;
        }
        if (
          !['mcq', 'multiple-select'].includes(g.questionType) &&
          (q.options.length || q.correctOptions.length)
        )
          return false;
        if (
          g.questionType === 'true-false' &&
          !/^(true|false)$/i.test(q.answer)
        )
          return false;
        return (
          new Set(q.options).size === q.options.length &&
          new Set(q.correctOptions).size === q.correctOptions.length
        );
      });

      const checks = structural.flatMap((q, questionIndex) => {
        const cited = chunks.filter((c) => q.chunkIds.includes(c.id));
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

      const supportedEntries = structural
        .map((q, i) => {
          const supportedDocs = new Set(
            checks
              .filter(
                (check, index) =>
                  check.questionIndex === i && supported.has(index),
              )
              .map((check) => check.documentId),
          );
          if (!supportedDocs.size) return undefined;
          const sources = chunks.filter(
            (c) =>
              q.chunkIds.includes(c.id) && supportedDocs.has(c.document_id),
          );
          const hash = questionHash(q.question, q.answer, q.options);
          return { q, sources, hash };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

      // Deduplicate identical questions within the same generated batch
      const seenBatchHashes = new Set<string>();
      const uniqueEntries = supportedEntries.filter((entry) => {
        if (seenBatchHashes.has(entry.hash)) return false;
        seenBatchHashes.add(entry.hash);
        return true;
      });

      if (!uniqueEntries.length) {
        stalled = before === ids.size ? stalled + 1 : 0;
        continue;
      }

      // Bulk duplicate-hash lookup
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

      // Batch embeddings for questions without an exact hash match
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

      // Concurrent semantic duplicate checks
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
      for (const { q, sources, hash } of uniqueEntries) {
        if (ids.size >= g.count) break;
        const exactExistingId = hashMatches.get(hash);
        let equivalent = exactExistingId;
        let reviewedHashes: string[] = [];
        const vector = vectorByHash.get(hash);
        if (!equivalent) {
          const review = reviewByHash.get(hash);
          equivalent = review?.id;
          reviewedHashes = review?.reviewedHashes ?? [];
          if (equivalent && sources.length) continue;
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
          batchModel,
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
      generatedCount: ids.size,
      reusedCount: reused.size,
      totalMs: Math.round(performance.now() - totalStart),
      retrievalMs: Math.round(retrievalMs),
      validationMs: Math.round(validationMs),
      embeddingMs: Math.round(embeddingMs),
      duplicateCheckMs: Math.round(duplicateCheckMs),
      inferenceMs: Math.round(inferenceMs),
      dbMs: Math.round(dbMs),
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
      ...(ids.size < g.count
        ? {
            partialCompletionReason:
              'Source material yielded fewer distinct validated questions',
          }
        : {}),
    };
  }
}
