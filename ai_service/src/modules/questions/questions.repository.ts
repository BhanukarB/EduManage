import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { Database } from '../common/database';
import {
  formatQuestionRow,
  questionFields,
  questionTypeToCode,
  type Generation,
  type Question,
  type Chunk,
  type Job,
  type QuestionTypeName,
} from '../common/contracts';
import type { Actor } from '../common/context';
import { config } from '../common/config';
import { QueuePublisher } from '../jobs/queue';
export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function questionHash(
  q: string,
  a: string,
  options: readonly string[] | null,
): string {
  const normalize = (s: string) =>
    s.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return digest([normalize(q), normalize(a), options?.map(normalize) ?? []]);
}
@Injectable()
export class QuestionsRepository {
  constructor(
    private readonly db: Database,
    @Optional() private readonly queue?: QueuePublisher,
  ) {}
  async materials(
    org: string,
    docs: string[],
    topics: string[],
  ): Promise<string[]> {
    return this.db.tenant(org, async (trx) => {
      const found = await trx<{ id: string }>('ai.documents')
        .whereIn('id', docs)
        .where('processing_status', 2)
        .select('id');
      const names = await trx<{ id: string; name: string }>('ai.topics')
        .whereIn('id', topics)
        .select('id', 'name');
      if (found.length !== docs.length || names.length !== topics.length)
        throw new NotFoundException('Requested material unavailable');
      return topics.map((id) => names.find((t) => t.id === id)!.name);
    });
  }
  async reusable(org: string, g: Generation): Promise<Question[]> {
    const rows = await this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .select(...questionFields)
        .where({
          verification_status: 1,
          question_type: questionTypeToCode(g.questionType),
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          language: g.language,
        })
        .modify((q) => {
          if (g.topicIds.length)
            q.whereIn(
              'id',
              trx('ai.question_topics')
                .whereIn('topic_id', g.topicIds)
                .select('question_id'),
            );
          if (g.documentIds.length)
            q.whereIn(
              'id',
              trx('ai.question_documents')
                .whereIn('document_id', g.documentIds)
                .where('verification_status', 1)
                .select('question_id'),
            );
        })
        .orderBy('id')
        .limit(g.count),
    );
    return rows.map(formatQuestionRow);
  }
  chunks(
    org: string,
    docs: string[],
    text: string,
    vector: number[],
  ): Promise<Chunk[]> {
    return this.db.tenant(org, (trx) =>
      trx<Chunk>('ai.document_chunks')
        .whereIn('document_id', docs)
        .select(
          'id',
          'document_id',
          'content',
          'metadata',
          'chunk_type',
          'page_number',
        )
        .orderByRaw(
          "coalesce(embedding <=> ?::vector, 2) - 0.15 * ts_rank(to_tsvector('simple',content),plainto_tsquery('simple',?))",
          [JSON.stringify(vector), text],
        )
        .limit(config.AI_RETRIEVAL_LIMIT),
    );
  }
  async enqueue(a: Actor, g: Generation): Promise<string> {
    const key = 'questions:' + (g.idempotencyKey ?? digest([g, a.userId]));
    const jobId = await this.db.write(async (trx) => {
      const values = {
        id: randomUUID(),
        organisation_id: a.organisationId,
        requested_by: a.userId,
        job_type: 'question-generation',
        idempotency_key: key,
        configuration: { generation: g },
      };
      await trx('ai.generation_jobs')
        .insert(values)
        .onConflict(['organisation_id', 'idempotency_key'])
        .ignore();
      const row = await trx<Job>('ai.generation_jobs')
        .where({ organisation_id: a.organisationId, idempotency_key: key })
        .first();
      if (
        !row ||
        row.requested_by !== a.userId ||
        digestOrdered(row.configuration.generation) !== digestOrdered(g)
      )
        throw new ConflictException('Idempotency key already used');
      return row.id;
    });
    await this.queue?.publish(jobId);
    return jobId;
  }
  async list(
    org: string,
    limit: number,
    offset: number,
    verifiedOnly: boolean,
    filters?: {
      questionType?: QuestionTypeName;
      difficulty?: string;
      gradeLevel?: string;
      language?: string;
      topicId?: string;
      documentId?: string;
      verificationStatus?: number;
    },
  ): Promise<Question[]> {
    const rows = await this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .select(...questionFields)
        .modify((q) => {
          if (verifiedOnly) q.where('verification_status', 1);
          else if (filters?.verificationStatus !== undefined)
            q.where('verification_status', filters.verificationStatus);
          if (filters?.questionType)
            q.where('question_type', questionTypeToCode(filters.questionType));
          if (filters?.difficulty) q.where('difficulty', filters.difficulty);
          if (filters?.gradeLevel) q.where('grade_level', filters.gradeLevel);
          if (filters?.language) q.where('language', filters.language);
          if (filters?.topicId)
            q.whereIn(
              'id',
              trx('ai.question_topics')
                .where('topic_id', filters.topicId)
                .select('question_id'),
            );
          if (filters?.documentId)
            q.whereIn(
              'id',
              trx('ai.question_documents')
                .where('document_id', filters.documentId)
                .select('question_id'),
            );
        })
        .orderBy('id')
        .limit(limit)
        .offset(offset),
    );
    return rows.map(formatQuestionRow);
  }
  async get(org: string, id: string, verifiedOnly: boolean): Promise<Question> {
    const row = await this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .where({ id })
        .modify((q) => {
          if (verifiedOnly) q.where('verification_status', 1);
        })
        .first<Question>(...questionFields),
    );
    if (!row) throw new NotFoundException();
    return formatQuestionRow(row);
  }
  async edit(
    a: Actor,
    id: string,
    changes: { answer?: string; explanation?: string },
    verify: boolean,
    verificationStatus = 1,
  ): Promise<{ id: string; copied?: boolean }> {
    return this.db.write(async (trx) => {
      const row = await trx<Question>('ai.questions')
        .where({ id, organisation_id: a.organisationId })
        .modify((q) => {
          if (a.branchId) q.whereRaw("metadata->>'createdBy' = ?", [a.userId]);
        })
        .forUpdate()
        .first();
      if (!row) {
        if (!verify) {
          const shared = await trx<
            Question & { visibility?: string; origin?: string }
          >('ai.questions')
            .where({ id, visibility: 'shared' })
            .first();
          if (shared) {
            const copyId = randomUUID();
            const nextAnswer = changes.answer ?? shared.answer;
            const nextExplanation = changes.explanation ?? shared.explanation;
            const hash = questionHash(
              shared.question,
              nextAnswer,
              shared.options,
            );
            await trx('ai.questions')
              .insert({
                id: copyId,
                question: shared.question,
                answer: nextAnswer,
                explanation: nextExplanation,
                options: shared.options ? JSON.stringify(shared.options) : null,
                question_type: shared.question_type,
                difficulty: shared.difficulty,
                grade_level: shared.grade_level,
                language: shared.language,
                metadata: { createdBy: a.userId, copiedFrom: shared.id },
                content_hash: hash,
                embedding: null,
                origin: 'teacher-created',
                visibility: 'organisation-private',
                organisation_id: a.organisationId,
                verification_status: 0,
              })
              .onConflict(['organisation_id', 'content_hash'])
              .ignore();
            const created = await trx<Question>('ai.questions')
              .where({ organisation_id: a.organisationId, content_hash: hash })
              .first('id');
            if (created) {
              const topicRows = await trx<{ topic_id: string }>(
                'ai.question_topics',
              )
                .where('question_id', shared.id)
                .select('topic_id');
              if (topicRows.length)
                await trx('ai.question_topics')
                  .insert(
                    topicRows.map((t) => ({
                      question_id: created.id,
                      topic_id: t.topic_id,
                    })),
                  )
                  .onConflict()
                  .ignore();
              return { id: created.id, copied: true };
            }
          }
        }
        throw new NotFoundException('Editable private question unavailable');
      }
      await trx('ai.questions')
        .where({ id })
        .update({
          ...changes,
          verification_status: verify ? verificationStatus : 0,
          updated_at: trx.fn.now(),
          ...(!verify
            ? {
                content_hash: questionHash(
                  row.question,
                  changes.answer ?? row.answer,
                  row.options,
                ),
                embedding: null,
              }
            : {}),
        });
      if (!verify)
        await trx('ai.question_documents')
          .where('question_id', id)
          .update({ verification_status: 0, updated_at: trx.fn.now() });
      return { id };
    });
  }
}
function digestOrdered(value: unknown): string {
  if (!value || typeof value !== 'object') return digest(value);
  return digest(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}
export async function ensureLease(
  trx: Knex.Transaction,
  job: Job,
  lease: string,
): Promise<void> {
  const row = await trx<Job>('ai.generation_jobs')
    .where({ id: job.id, status: 1 })
    .whereRaw("configuration->>'lease'=?", [lease])
    .forUpdate()
    .first('id');
  if (!row) throw new ConflictException('Job lease expired');
}
