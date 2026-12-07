import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Models, type Embedding } from '../providers/models';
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

const itemSchema = z.strictObject({
  question: z.string().trim().min(1).max(2000),
  answer: z.string().trim().min(1).max(4000),
  explanation: z.string().max(4000),
  options: z.array(z.string().min(1).max(500)).max(12),
  correctOptions: z.array(z.string()).max(12),
  chunkIds: z.array(z.uuid()).max(8),
  topicIds: z.array(z.uuid()).max(20),
});

@Injectable()
export class QuestionsService {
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
    const valid = new Set<number>();
    for (
      let offset = 0;
      offset < items.length;
      offset += config.AI_VALIDATION_BATCH_SIZE
    ) {
      const slice = items.slice(
        offset,
        offset + config.AI_VALIDATION_BATCH_SIZE,
      );
      const check = await this.models.structured(
        'questionValidation',
        {
          instruction:
            'For each item, verify that the entire item is safe, age-appropriate educational material. When passages are supplied, also require that they fully support the answer. Return {"results":[{"index":number,"supported":boolean}]}.',
          data: JSON.stringify(slice),
        },
        z.strictObject({
          results: z.array(
            z.strictObject({ index: z.number().int(), supported: z.boolean() }),
          ),
        }),
      );
      for (const r of check.value.results) {
        if (r.supported && slice.some((item) => item.index === r.index))
          valid.add(r.index);
      }
    }
    return valid;
  }

  async generate(job: Job, lease: string): Promise<Record<string, unknown>> {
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
    const chunks: Chunk[] = g.documentIds.length
      ? await this.repo.chunks(
          org,
          g.documentIds,
          subject,
          await this.models.embed('embedding', subject),
        )
      : [];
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
      const candidates = await this.repo.crossDocumentCandidates(
        org,
        g,
        allowedTopicIds,
        [...ids],
        g.count - ids.size,
      );
      for (const documentId of new Set(chunks.map((c) => c.document_id))) {
        const remaining = candidates.filter((q) => !ids.has(q.id));
        if (!remaining.length) break;
        const cited = chunks
          .filter((c) => c.document_id === documentId)
          .slice(0, 3);
        const passages = cited.map((c) => c.content);
        const supportedIndices = await this.validateBatchSupported(
          remaining.map((c, index) => ({
            index,
            question: c.question,
            answer: c.answer,
            passages,
          })),
        );
        const toMap = remaining.filter((_, index) =>
          supportedIndices.has(index),
        );
        if (toMap.length > 0) {
          await this.repo.saveCrossDocumentMappings(job, lease, toMap, cited);
          for (const q of toMap) {
            ids.add(q.id);
            reused.add(q.id);
            existingStems.add(q.question);
          }
          await checkpoint();
        }
      }
    }

    const imageChunk = chunks.find((c) => c.metadata.imageKey);
    const visual =
      imageChunk?.metadata.imageKey && g.questionType === 'diagram-based'
        ? [await this.storage.bytes(imageChunk.metadata.imageKey)]
        : [];

    for (
      let calls = 0, stalled = 0;
      ids.size < g.count && stalled < 2 && calls < g.count + 2;
      calls++
    ) {
      const before = ids.size;
      const count = Math.min(
        g.count - ids.size,
        config.AI_GENERATION_BATCH_SIZE,
      );
      const batch = await this.models.structured(
        'questionGeneration',
        {
          instruction:
            'Generate up to ' +
            count +
            ' distinct educational questions matching the filters. Cite only evidence supporting both question and answer. Return {"questions":[{"question":string,"answer":string,"explanation":string,"options":string[],"correctOptions":string[],"chunkIds":UUID[],"topicIds":UUID[]}]}. Use empty arrays when inapplicable.',
          data: JSON.stringify({
            filters: g,
            topics: resolvedTopics,
            sources: chunks.map((c) => ({ id: c.id, text: c.content })),
            previouslySelected: [...existingStems]
              .slice(-20)
              .map((text) => text?.slice(0, 200)),
            variation: calls,
          }),
          images: visual,
        },
        z.strictObject({ questions: z.array(itemSchema).max(count) }),
      );

      if (!batch.value.questions.length) break;
      const structural = batch.value.questions.filter((q) => {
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
      const supported = await this.validateBatchSupported(
        checks.map((check, index) => ({ ...check, index })),
      );
      for (let i = 0; i < structural.length; i++) {
        if (ids.size >= g.count) break;
        const q = structural[i];
        const supportedDocs = new Set(
          checks
            .filter(
              (check, index) =>
                check.questionIndex === i && supported.has(index),
            )
            .map((check) => check.documentId),
        );
        if (!supportedDocs.size) continue;
        const sources = chunks.filter(
          (c) => q.chunkIds.includes(c.id) && supportedDocs.has(c.document_id),
        );
        const hash = questionHash(q.question, q.answer, q.options);
        const exactExistingId = await this.duplicates.findByHash(org, g, hash);
        let equivalent = exactExistingId;
        let reviewedHashes: string[] = [];
        let vector: Embedding | undefined;
        if (!equivalent) {
          vector = await this.models.embed(
            'embedding',
            [q.question, q.answer, ...q.options].join(' '),
          );
          const review = await this.duplicates.equivalent(
            org,
            g,
            q.question,
            q.answer,
            q.options,
            vector,
          );
          equivalent = review.id;
          reviewedHashes = review.reviewedHashes;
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
          batch.model,
          effectiveTopics,
          sources,
          reviewedHashes,
        );
        if (saved) {
          ids.add(saved);
          existingStems.add(q.question);
        }
      }
      stalled = before === ids.size ? stalled + 1 : 0;
    }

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
