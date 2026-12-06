import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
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
import { ensureLease } from '../jobs/lease';
import { Models, type Embedding } from '../providers/models';
import { cosineDistance, embeddingColumns } from '../common/embedding';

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
    @Optional() private readonly models?: Models,
  ) {}

  async materials(
    org: string,
    docs: string[],
    topics: string[],
  ): Promise<{ topicNames: string[]; documentTopicIds: string[] }> {
    return this.db.tenant(org, async (trx) => {
      const found = docs.length
        ? await trx<{ id: string; metadata: { topicIds?: unknown } | null }>(
            'ai.documents',
          )
            .whereIn('id', docs)
            .where('processing_status', 2)
            .select('id', 'metadata')
        : [];
      const names = topics.length
        ? await trx<{ id: string; name: string }>('ai.topics')
            .whereIn('id', topics)
            .select('id', 'name')
        : [];
      if (found.length !== docs.length || names.length !== topics.length) {
        throw new NotFoundException('Requested material unavailable');
      }
      const docTopics = new Set<string>();
      for (const doc of found) {
        const raw = doc.metadata?.topicIds;
        if (Array.isArray(raw)) {
          for (const id of raw) {
            if (typeof id === 'string') docTopics.add(id);
          }
        }
      }
      return {
        topicNames: topics.map((id) => names.find((t) => t.id === id)!.name),
        documentTopicIds: [...docTopics],
      };
    });
  }

  async topicNamesByIds(
    org: string,
    topicIds: string[],
  ): Promise<Array<{ id: string; name: string }>> {
    if (!topicIds.length) return [];
    return this.db.tenant(org, (trx) =>
      trx<{ id: string; name: string }>('ai.topics')
        .whereIn('id', topicIds)
        .select('id', 'name'),
    );
  }

  async reusable(org: string, g: Generation): Promise<Question[]> {
    const rows = await this.db.tenant<Question[]>(org, (trx) =>
      trx<Question>('ai.questions')
        .select<Question[]>(...questionFields)
        .where({
          verification_status: 1,
          question_type: questionTypeToCode(g.questionType),
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          language: g.language,
        })
        .modify((q) => {
          if (g.topicIds.length) {
            q.whereIn(
              'id',
              trx('ai.question_topics')
                .whereIn('topic_id', g.topicIds)
                .select('question_id'),
            );
          }
          if (g.documentIds.length) {
            q.whereIn(
              'id',
              trx('ai.question_documents')
                .whereIn('document_id', g.documentIds)
                .where('verification_status', 1)
                .select('question_id'),
            );
          }
        })
        .orderBy('id')
        .limit(g.count),
    );
    return rows.map(formatQuestionRow);
  }

  async crossDocumentCandidates(
    org: string,
    g: Generation,
    topicIds: string[],
    excludeIds: string[],
    limit: number,
  ): Promise<Question[]> {
    if (!topicIds.length || !g.documentIds.length || limit <= 0) return [];
    const rows = await this.db.tenant<Question[]>(org, (trx) =>
      trx<Question>('ai.questions')
        .select<Question[]>(...questionFields)
        .where({
          verification_status: 1,
          question_type: questionTypeToCode(g.questionType),
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          language: g.language,
        })
        .whereIn(
          'id',
          trx('ai.question_topics')
            .whereIn('topic_id', topicIds)
            .select('question_id'),
        )
        .modify((q) => {
          if (excludeIds.length) q.whereNotIn('id', excludeIds);
        })
        .orderBy('id')
        .limit(limit),
    );
    return rows.map(formatQuestionRow);
  }

  chunks(
    org: string,
    docs: string[],
    text: string,
    vector: Embedding,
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
          "coalesce(?, 2) - 0.15 * ts_rank(to_tsvector('simple',content),plainto_tsquery('simple',?))",
          [cosineDistance(trx, vector), text],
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
      ) {
        throw new ConflictException('Idempotency key already used');
      }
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
    const rows = await this.db.tenant<Question[]>(org, (trx) =>
      trx<Question>('ai.questions')
        .select<Question[]>(...questionFields)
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
    const existing = await this.db.tenant(a.organisationId, (trx) =>
      trx<Question>('ai.questions').where({ id }).first<Question>(),
    );
    if (!existing) throw new NotFoundException('Question not found');

    let nextEmbedding: Embedding | undefined;
    if (
      !verify &&
      (changes.answer !== undefined || changes.explanation !== undefined) &&
      this.models
    ) {
      const nextAnswer = changes.answer ?? existing.answer;
      nextEmbedding = await this.models.embed(
        'embedding',
        `${existing.question} ${nextAnswer}`,
      );
    }

    return this.db.write(async (trx) => {
      const row = await trx<Question>('ai.questions')
        .where({ id, organisation_id: a.organisationId })
        .modify((q) => {
          if (a.branchId) q.whereRaw("metadata->>'createdBy' = ?", [a.userId]);
        })
        .forUpdate()
        .first<Question>();

      if (!row) {
        if (!verify && existing.visibility === 'shared') {
          const copyId = randomUUID();
          const nextAnswer = changes.answer ?? existing.answer;
          const nextExplanation = changes.explanation ?? existing.explanation;
          const hash = questionHash(
            existing.question,
            nextAnswer,
            existing.options,
          );
          await trx('ai.questions')
            .insert({
              id: copyId,
              question: existing.question,
              answer: nextAnswer,
              explanation: nextExplanation,
              options: existing.options
                ? JSON.stringify(existing.options)
                : null,
              question_type: existing.question_type,
              difficulty: existing.difficulty,
              grade_level: existing.grade_level,
              language: existing.language,
              metadata: { createdBy: a.userId, copiedFrom: existing.id },
              content_hash: hash,
              ...embeddingColumns(nextEmbedding),
              origin: 'teacher-created',
              visibility: 'organisation-private',
              organisation_id: a.organisationId,
              verification_status: 0,
            })
            .onConflict()
            .ignore();
          const created = await trx<Question>('ai.questions')
            .where({ organisation_id: a.organisationId, content_hash: hash })
            .first('id');
          if (created) {
            const topicRows = await trx<{ topic_id: string }>(
              'ai.question_topics',
            )
              .where('question_id', existing.id)
              .select('topic_id');
            if (topicRows.length) {
              await trx('ai.question_topics')
                .insert(
                  topicRows.map((t) => ({
                    question_id: created.id,
                    topic_id: t.topic_id,
                  })),
                )
                .onConflict()
                .ignore();
            }
            return { id: created.id, copied: true };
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
                ...embeddingColumns(nextEmbedding),
              }
            : {}),
        });

      if (!verify) {
        await trx('ai.question_documents')
          .where('question_id', id)
          .update({ verification_status: 0, updated_at: trx.fn.now() });
      } else if (verificationStatus === 1) {
        await trx('ai.question_documents')
          .where('question_id', id)
          .whereRaw('jsonb_array_length(sources) > 0')
          .update({ verification_status: 1, updated_at: trx.fn.now() });
      }
      return { id };
    });
  }

  async publishShared(
    a: Actor,
    id: string,
  ): Promise<{ id: string; shared: boolean }> {
    if (a.branchId) {
      throw new ForbiddenException(
        'Organisation-wide permission required to publish shared questions',
      );
    }
    const row = await this.db.tenant(a.organisationId, (trx) =>
      trx<Question>('ai.questions')
        .where({ id, organisation_id: a.organisationId })
        .first<Question>(),
    );
    if (!row) throw new NotFoundException('Private question not found');
    if (row.verification_status !== 1) {
      throw new ConflictException(
        'Only verified questions can be published to the shared repository',
      );
    }

    if (this.models) {
      const safety = await this.models.structured(
        'publication',
        {
          instruction:
            'Determine if this educational Q&A is safe for public shared reuse across schools (contains NO personal names, student data, school/org names, private links, or sensitive information). Return {"safeToShare":boolean}.',
          data: JSON.stringify({
            question: row.question,
            answer: row.answer,
            explanation: row.explanation,
          }),
        },
        z.strictObject({ safeToShare: z.boolean() }),
      );
      if (!safety.value.safeToShare) {
        throw new ConflictException(
          'Question contains private or sensitive content and cannot be shared',
        );
      }
    }

    const hash = questionHash(row.question, row.answer, row.options);
    const sharedId = await this.db.write(async (trx) => {
      const candidateId = randomUUID();
      await trx('ai.questions')
        .insert({
          id: candidateId,
          question: row.question,
          answer: row.answer,
          explanation: row.explanation,
          options: row.options ? JSON.stringify(row.options) : null,
          question_type: row.question_type,
          difficulty: row.difficulty,
          grade_level: row.grade_level,
          language: row.language,
          metadata: row.metadata ?? null,
          content_hash: hash,
          ...embeddingColumns(),
          origin: row.origin ?? 'teacher-created',
          visibility: 'shared',
          organisation_id: null,
          verification_status: 1,
        })
        .onConflict()
        .ignore();

      const sharedRow = await trx<Question>('ai.questions')
        .where({ visibility: 'shared', content_hash: hash })
        .first('id');
      if (!sharedRow) throw new Error('Shared question missing after publish');

      const topicRows = await trx<{ topic_id: string }>('ai.question_topics')
        .where('question_id', row.id)
        .select('topic_id');
      if (topicRows.length) {
        await trx('ai.question_topics')
          .insert(
            topicRows.map((t) => ({
              question_id: sharedRow.id,
              topic_id: t.topic_id,
            })),
          )
          .onConflict()
          .ignore();
      }
      return sharedRow.id;
    });

    return { id: sharedId, shared: true };
  }

  async findByHash(
    org: string,
    g: Generation,
    hash: string,
  ): Promise<string | undefined> {
    const row = await this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .where({
          question_type: questionTypeToCode(g.questionType),
          language: g.language,
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          content_hash: hash,
        })
        .whereIn('verification_status', [0, 1])
        .first('id'),
    );
    return row?.id;
  }

  findSemanticCandidates(
    org: string,
    g: Generation,
    vector: Embedding,
  ): Promise<
    Pick<Question, 'id' | 'question' | 'answer' | 'options' | 'content_hash'>[]
  > {
    return this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions')
        .select('id', 'question', 'answer', 'options', 'content_hash')
        .where({
          question_type: questionTypeToCode(g.questionType),
          language: g.language,
          difficulty: g.difficulty,
          grade_level: g.gradeLevel,
          verification_status: 1,
        })
        .where('embedding_space_id', vector.spaceId)
        .whereRaw('? < ?', [
          cosineDistance(trx, vector),
          config.AI_SIMILARITY_DISTANCE,
        ])
        .orderBy(cosineDistance(trx, vector))
        .limit(3),
    );
  }

  async saveCrossDocumentMappings(
    job: Job,
    lease: string,
    questionIds: string[],
    chunks: Chunk[],
  ): Promise<void> {
    await this.db.write(async (trx) => {
      await ensureLease(trx, job, lease);
      for (const qId of questionIds) {
        for (const document_id of new Set(chunks.map((c) => c.document_id))) {
          const docSources = chunks
            .filter((c) => c.document_id === document_id)
            .slice(0, 3)
            .map((c) => ({ chunkId: c.id, page: c.page_number }));
          if (docSources.length) {
            await trx('ai.question_documents')
              .insert({
                question_id: qId,
                document_id,
                sources: JSON.stringify(docSources),
                verification_status: 1,
              })
              .onConflict()
              .ignore();
          }
        }
      }
    });
  }

  async saveGeneratedQuestion(
    job: Job,
    lease: string,
    g: Generation,
    q: {
      question: string;
      answer: string;
      explanation: string;
      options: string[];
      correctOptions: string[];
    },
    hash: string,
    vector: Embedding | undefined,
    equivalent: string | undefined,
    modelId: string,
    effectiveTopics: string[],
    sources: Chunk[],
  ): Promise<string | undefined> {
    const org = job.organisation_id;
    return this.db.write<string | undefined>(async (trx) => {
      await ensureLease(trx, job, lease);
      if (g.documentIds.length > 0) {
        const grants = await trx('ai.document_access')
          .where({ organisation_id: org })
          .whereIn('document_id', g.documentIds)
          .forShare()
          .select('id');
        if (grants.length !== g.documentIds.length)
          throw new Error('Document access revoked');
      }

      if (!equivalent) {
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
            ...embeddingColumns(vector),
            origin: sources.length ? 'document-generated' : 'topic-generated',
            organisation_id: org,
            model_id: modelId,
          })
          .onConflict()
          .ignore();
      }

      const row = await trx<Question>('ai.questions')
        .modify((query) => {
          if (equivalent) {
            query
              .where({ id: equivalent })
              .whereIn('verification_status', [0, 1])
              .where((scope) => {
                scope
                  .whereNull('organisation_id')
                  .orWhere('organisation_id', org);
              });
          } else {
            query.where({ organisation_id: org, content_hash: hash });
          }
        })
        .forShare()
        .first<
          Pick<Question, 'id' | 'verification_status' | 'organisation_id'>
        >('id', 'verification_status', 'organisation_id');

      if (!row || row.verification_status === 2) return undefined;

      if (row.organisation_id === org && effectiveTopics.length) {
        await trx('ai.question_topics')
          .insert(
            effectiveTopics.map((topic_id) => ({
              question_id: row.id,
              topic_id,
            })),
          )
          .onConflict()
          .ignore();
      }
      for (const document_id of new Set(sources.map((c) => c.document_id))) {
        await trx('ai.question_documents')
          .insert({
            question_id: row.id,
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
      return row.id;
    });
  }
}

function digestOrdered(value: unknown): string {
  if (!value || typeof value !== 'object') return digest(value);
  return digest(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}
