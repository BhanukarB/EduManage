import { Duplicates } from './duplicates';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Models } from '../providers/models';
import { Database } from '../common/database';
import {
  QuestionsRepository,
  ensureLease,
  questionHash,
} from './questions.repository';
import {
  generation,
  questionTypeToCode,
  type Job,
  type Generation,
  type Question,
} from '../common/contracts';
import type { Actor } from '../common/context';
import { Storage } from '../documents/storage';
const item = z.strictObject({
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
    private readonly db: Database,
    private readonly models: Models,
    private readonly storage: Storage,
  ) {}
  async request(
    a: Actor,
    g: Generation,
  ): Promise<{ questions: Question[] } | { jobId: string }> {
    await this.repo.materials(a.organisationId, g.documentIds, g.topicIds);
    const questions = await this.repo.reusable(a.organisationId, g);
    return questions.length === g.count
      ? { questions }
      : { jobId: await this.repo.enqueue(a, g) };
  }
  async generate(job: Job, lease: string): Promise<Record<string, unknown>> {
    const g = generation.parse(job.configuration.generation),
      org = job.organisation_id;
    const names = await this.repo.materials(org, g.documentIds, g.topicIds);
    const ids = new Set((await this.repo.reusable(org, g)).map((q) => q.id));
    const subject = [...names, g.questionType, g.gradeLevel, g.difficulty].join(
      ' ',
    );
    const chunks = g.documentIds.length
      ? await this.repo.chunks(
          org,
          g.documentIds,
          subject,
          await this.models.embed(subject),
        )
      : [];
    if (g.documentIds.length && !chunks.length)
      throw new UnprocessableEntityException('No source chunks');
    const images = chunks.find((c) => c.metadata.imageKey);
    const visual =
      images?.metadata.imageKey && g.questionType === 'diagram-based'
        ? [await this.storage.bytes(images.metadata.imageKey)]
        : [];
    let inputTokens = 0,
      outputTokens = 0,
      modelId: string | undefined;
    for (let calls = 0; ids.size < g.count && calls < g.count + 2; calls++) {
      const count = Math.min(g.count - ids.size, 3);
      const batch = await this.models.structured(
        {
          instruction:
            'Generate exactly ' +
            count +
            ' distinct educational questions matching the filters. Cite only evidence supporting both question and answer. Return {"questions":[{"question":string,"answer":string,"explanation":string,"options":string[],"correctOptions":string[],"chunkIds":UUID[],"topicIds":UUID[]}]}. Use empty arrays when inapplicable.',
          data: JSON.stringify({
            filters: g,
            topics: g.topicIds.map((id) => ({
              id,
              name: names[g.topicIds.indexOf(id)],
            })),
            sources: chunks.map((c) => ({ id: c.id, text: c.content })),
            variation: calls,
          }),
          images: visual,
        },
        z.strictObject({ questions: z.array(item).min(1).max(count) }),
      );
      modelId = batch.model;
      inputTokens += batch.inputTokens;
      outputTokens += batch.outputTokens;
      for (const q of batch.value.questions) {
        if (
          q.topicIds.some((id) => !g.topicIds.includes(id)) ||
          (g.topicIds.length && !q.topicIds.length)
        )
          continue;
        const sources = chunks.filter((c) => q.chunkIds.includes(c.id));
        if (
          sources.length !== new Set(q.chunkIds).size ||
          (chunks.length && !sources.length)
        )
          continue;
        if (
          ['mcq', 'multiple-select'].includes(g.questionType) &&
          (q.options.length < 2 ||
            !q.correctOptions.length ||
            q.correctOptions.some((v) => !q.options.includes(v)) ||
            (g.questionType === 'mcq' && q.correctOptions.length !== 1))
        )
          continue;
        if (sources.length) {
          const check = await this.models.structured(
            {
              instruction:
                'Does every cited passage support this answer to the question? Return {"supported":boolean}.',
              data: JSON.stringify({
                question: q.question,
                answer: q.answer,
                passages: sources.map((c) => c.content),
              }),
            },
            z.strictObject({ supported: z.boolean() }),
          );
          inputTokens += check.inputTokens;
          outputTokens += check.outputTokens;
          if (!check.value.supported) continue;
        }
        const vector = JSON.stringify(
          await this.models.embed(q.question + ' ' + q.answer),
        );
        const hash = questionHash(q.question, q.answer, q.options);
        const equivalent = await this.duplicates.equivalent(
          org,
          g,
          q.question,
          q.answer,
          q.options,
          hash,
          vector,
        );
        const saved = await this.db.write(async (trx) => {
          await ensureLease(trx, job, lease);
          const grants = await trx('ai.document_access')
            .where({ organisation_id: org })
            .whereIn('document_id', g.documentIds)
            .forShare()
            .select('id');
          if (grants.length !== g.documentIds.length)
            throw new Error('Document access revoked');
          if (!equivalent)
            await trx('ai.questions')
              .insert({
                id: randomUUID(),
                question: q.question,
                answer: q.answer,
                explanation: q.explanation,
                options: JSON.stringify(q.options),
                question_type: questionTypeToCode(g.questionType),
                difficulty: g.difficulty,
                grade_level: g.gradeLevel,
                language: g.language,
                metadata: {
                  createdBy: job.requested_by,
                  correctOptions: q.correctOptions,
                },
                content_hash: hash,
                embedding: vector,
                origin: sources.length
                  ? 'document-generated'
                  : 'topic-generated',
                organisation_id: org,
                model_id: batch.model,
              })
              .onConflict()
              .ignore();
          const saved = await trx<Question>('ai.questions')
            .modify((query) => {
              if (equivalent)
                query
                  .where({ id: equivalent, verification_status: 1 })
                  .where((scope) =>
                    scope
                      .whereNull('organisation_id')
                      .orWhere('organisation_id', org),
                  );
              else query.where({ organisation_id: org, content_hash: hash });
            })
            .forShare()
            .first('id', 'verification_status', 'organisation_id');
          if (!saved || saved.verification_status === 2) return undefined;
          if (saved.organisation_id === org && q.topicIds.length)
            await trx('ai.question_topics')
              .insert(
                [...new Set(q.topicIds)].map((topic_id) => ({
                  question_id: saved.id,
                  topic_id,
                })),
              )
              .onConflict()
              .ignore();
          for (const document_id of new Set(
            sources.map((c) => c.document_id),
          )) {
            await trx('ai.question_documents')
              .insert({
                question_id: saved.id,
                document_id,
                sources: JSON.stringify(
                  sources
                    .filter((c) => c.document_id === document_id)
                    .map((c) => ({ chunkId: c.id, page: c.page_number })),
                ),
                verification_status: 1,
              })
              .onConflict()
              .ignore();
          }
          return saved.id;
        });
        if (saved) ids.add(saved);
      }
    }
    if (ids.size !== g.count)
      throw new Error('Insufficient validated questions');
    return { questionIds: [...ids], inputTokens, outputTokens, modelId };
  }
}
