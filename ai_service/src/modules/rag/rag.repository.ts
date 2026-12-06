import { type Embedding } from '../providers/models';
import { cosineDistance, embeddingColumns } from '../common/embedding';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../common/database';
import { config } from '../common/config';
import {
  questionTypeToCode,
  type Chunk,
  type Question,
} from '../common/contracts';
import { questionHash } from '../questions/questions.repository';

const source = z.object({ chunkId: z.uuid() });

@Injectable()
export class RagRepository {
  constructor(private readonly db: Database) {}

  async findExactReusedAnswer(
    org: string,
    documentIds: string[],
    question: string,
  ): Promise<
    | {
        answer: string;
        chunks: Pick<
          Chunk,
          'id' | 'document_id' | 'page_number' | 'metadata'
        >[];
      }
    | undefined
  > {
    return this.db.tenant(org, async (trx) => {
      const row = await trx<Question>('ai.questions as q')
        .join('ai.question_documents as d', 'q.id', 'd.question_id')
        .where({ 'q.verification_status': 1, 'd.verification_status': 1 })
        .whereIn('d.document_id', documentIds)
        .whereRaw('lower(btrim(q.question)) = lower(?)', [question])
        .select('q.answer', 'd.sources', 'd.document_id')
        .first<{ answer: string; sources: unknown; document_id: string }>();
      if (!row) return;
      const refs = z.array(source).safeParse(row.sources);
      if (!refs.success) return;
      const chunks = await trx<Chunk>('ai.document_chunks')
        .where('document_id', row.document_id)
        .whereIn(
          'id',
          refs.data.map((r) => r.chunkId),
        )
        .select('id', 'document_id', 'page_number', 'metadata');
      if (chunks.length) return { answer: row.answer, chunks };
    });
  }

  findSemanticAnswerCandidates(
    org: string,
    documentIds: string[],
    queryEmbedding: Embedding,
  ): Promise<
    Array<{
      id: string;
      question: string;
      answer: string;
      sources: unknown;
      document_id: string;
    }>
  > {
    return this.db.tenant(org, (trx) =>
      trx<Question>('ai.questions as q')
        .join('ai.question_documents as d', 'q.id', 'd.question_id')
        .where({ 'q.verification_status': 1, 'd.verification_status': 1 })
        .whereIn('d.document_id', documentIds)
        .whereNotNull('q.embedding')
        .where('q.embedding_space_id', queryEmbedding.spaceId)
        .whereRaw('? < ?', [
          cosineDistance(trx, queryEmbedding, 'q'),
          config.AI_SIMILARITY_DISTANCE,
        ])
        .orderBy(cosineDistance(trx, queryEmbedding, 'q'))
        .select<
          Array<{
            id: string;
            question: string;
            answer: string;
            sources: unknown;
            document_id: string;
          }>
        >('q.id', 'q.question', 'q.answer', 'd.sources', 'd.document_id')
        .limit(3),
    );
  }

  findChunksByIds(
    org: string,
    documentId: string,
    chunkIds: string[],
  ): Promise<Pick<Chunk, 'id' | 'document_id' | 'page_number' | 'metadata'>[]> {
    return this.db.tenant(org, (trx) =>
      trx<Chunk>('ai.document_chunks')
        .where('document_id', documentId)
        .whereIn('id', chunkIds)
        .select('id', 'document_id', 'page_number', 'metadata'),
    );
  }

  async saveStudentAskedPair(
    org: string,
    pair: { question: string; answer: string },
    pairEmbedding: Embedding,
    modelId: string,
    cited: Pick<Chunk, 'id' | 'document_id' | 'page_number'>[],
    documentTopicIds: string[],
  ): Promise<void> {
    await this.db.write(async (trx) => {
      const hash = questionHash(pair.question, pair.answer, null);
      await trx('ai.questions')
        .insert({
          id: randomUUID(),
          question: pair.question,
          answer: pair.answer,
          question_type: questionTypeToCode('short-answer'),
          difficulty: 'medium',
          grade_level: 'general',
          language: 'en',
          origin: 'student-asked',
          visibility: 'organisation-private',
          verification_status: 0,
          organisation_id: org,
          content_hash: hash,
          ...embeddingColumns(pairEmbedding),
          model_id: modelId,
        })
        .onConflict()
        .ignore();

      const row = await trx<Question>('ai.questions')
        .where({ organisation_id: org, content_hash: hash })
        .first('id');
      if (row) {
        for (const doc of new Set(cited.map((c) => c.document_id))) {
          await trx('ai.question_documents')
            .insert({
              question_id: row.id,
              document_id: doc,
              sources: JSON.stringify(
                cited
                  .filter((c) => c.document_id === doc)
                  .map((c) => ({ chunkId: c.id, page: c.page_number })),
              ),
              verification_status: 1,
            })
            .onConflict()
            .ignore();
        }
        if (documentTopicIds.length > 0) {
          await trx('ai.question_topics')
            .insert(
              documentTopicIds
                .slice(0, 4)
                .map((topic_id) => ({ question_id: row.id, topic_id })),
            )
            .onConflict()
            .ignore();
        }
      }
    });
  }
}
