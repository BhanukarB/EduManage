import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { z } from 'zod';
import { Models, type Embedding } from '../providers/models';
import { config } from '../common/config';
import { QuestionsRepository, questionHash } from './questions.repository';
import { Duplicates } from './duplicates';
import { JobsService } from '../jobs/jobs.service';
import {
  generation,
  type Job,
  type Generation,
  type Question,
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
  ): Promise<{ questions: Question[] } | { jobId: string }> {
    await this.repo.materials(a.organisationId, g.documentIds, g.topicIds);
    const questions = await this.repo.reusable(a.organisationId, g);
    if (questions.length === g.count) {
      return { questions };
    }
    if (this.jobs) {
      await this.jobs.checkOrgDailyBudget(a.organisationId);
    }
    return { jobId: await this.repo.enqueue(a, g) };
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
            'For each item, verify whether the cited passages fully support the answer to the question. Return {"results":[{"index":number,"supported":boolean}]}.',
          data: JSON.stringify(slice),
        },
        z.strictObject({
          results: z.array(
            z.strictObject({ index: z.number().int(), supported: z.boolean() }),
          ),
        }),
      );
      for (const r of check.value.results) {
        if (r.supported) valid.add(r.index);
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

    const allowedTopicIds = [...new Set([...g.topicIds, ...documentTopicIds])];
    const resolvedTopics =
      g.topicIds.length > 0
        ? g.topicIds.map((id, idx) => ({ id, name: topicNames[idx] }))
        : await this.repo.topicNamesByIds(org, documentTopicIds);

    const ids = new Set((await this.repo.reusable(org, g)).map((q) => q.id));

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
      throw new UnprocessableEntityException('No source chunks');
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
      if (candidates.length > 0) {
        const passages = chunks.slice(0, 4).map((c) => c.content);
        const supportedIndices = await this.validateBatchSupported(
          candidates.map((c, index) => ({
            index,
            question: c.question,
            answer: c.answer,
            passages,
          })),
        );
        const toMap = candidates
          .filter((_, index) => supportedIndices.has(index))
          .map((q) => q.id);
        if (toMap.length > 0) {
          await this.repo.saveCrossDocumentMappings(job, lease, toMap, chunks);
          for (const qId of toMap) ids.add(qId);
        }
      }
    }

    const imageChunk = chunks.find((c) => c.metadata.imageKey);
    const visual =
      imageChunk?.metadata.imageKey && g.questionType === 'diagram-based'
        ? [await this.storage.bytes(imageChunk.metadata.imageKey)]
        : [];

    for (let calls = 0; ids.size < g.count && calls < g.count + 2; calls++) {
      const count = Math.min(
        g.count - ids.size,
        config.AI_GENERATION_BATCH_SIZE,
      );
      const batch = await this.models.structured(
        'questionGeneration',
        {
          instruction:
            'Generate exactly ' +
            count +
            ' distinct educational questions matching the filters. Cite only evidence supporting both question and answer. Return {"questions":[{"question":string,"answer":string,"explanation":string,"options":string[],"correctOptions":string[],"chunkIds":UUID[],"topicIds":UUID[]}]}. Use empty arrays when inapplicable.',
          data: JSON.stringify({
            filters: g,
            topics: resolvedTopics,
            sources: chunks.map((c) => ({ id: c.id, text: c.content })),
            variation: calls,
          }),
          images: visual,
        },
        z.strictObject({ questions: z.array(itemSchema).min(1).max(count) }),
      );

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
        return true;
      });

      const toValidate = structural
        .map((q, index) => ({
          index,
          question: q.question,
          answer: q.answer,
          passages: chunks
            .filter((c) => q.chunkIds.includes(c.id))
            .map((c) => c.content),
        }))
        .filter((item) => item.passages.length > 0);

      const supportedIndices =
        toValidate.length > 0
          ? await this.validateBatchSupported(toValidate)
          : new Set<number>();

      for (let i = 0; i < structural.length; i++) {
        if (ids.size >= g.count) break;
        const q = structural[i];
        const sources = chunks.filter((c) => q.chunkIds.includes(c.id));
        if (sources.length > 0 && !supportedIndices.has(i)) continue;

        const hash = questionHash(q.question, q.answer, q.options);
        const exactExistingId = await this.duplicates.findByHash(org, g, hash);
        let equivalent = exactExistingId;
        let vector: Embedding | undefined;
        if (!equivalent) {
          vector = await this.models.embed(
            'embedding',
            q.question + ' ' + q.answer,
          );
          equivalent = await this.duplicates.equivalent(
            org,
            g,
            q.question,
            q.answer,
            q.options,
            hash,
            vector,
          );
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
        );
        if (saved) ids.add(saved);
      }
    }

    if (ids.size !== g.count)
      throw new Error('Insufficient validated questions');
    return { questionIds: [...ids] };
  }
}
