import '../src/env';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { UnprocessableEntityException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Database } from '../src/modules/common/database';
import { AccessGuard, type Actor } from '../src/modules/common/context';
import { QuestionsController } from '../src/modules/questions/questions.controller';
import {
  QuestionsRepository,
  digest,
} from '../src/modules/questions/questions.repository';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { Duplicates } from '../src/modules/questions/duplicates';
import { TopicsController } from '../src/modules/topics/topics.controller';
import { TopicsService } from '../src/modules/topics/topics.service';
import { TopicsRepository } from '../src/modules/topics/topics.repository';
import { DocumentsController } from '../src/modules/documents/documents.controller';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { DocumentsRepository } from '../src/modules/documents/documents.repository';
import { Storage } from '../src/modules/documents/storage';
import { Models } from '../src/modules/providers/models';
import { JobsController } from '../src/modules/jobs/jobs.controller';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { JobsRepository } from '../src/modules/jobs/jobs.repository';
import { z } from 'zod';

(process.env.AI_BANK_DB_TEST === '1' ? describe : describe.skip)(
  'Question Bank HTTP and PostgreSQL RLS',
  () => {
    const actor: Actor = {
      userId: randomUUID(),
      organisationId: randomUUID(),
      branchId: null,
      role: 'teacher',
      permissions: ['ai_read', 'ai_manage', 'ai_verify'],
    };
    const org = actor.organisationId;
    const documentId = randomUUID(),
      topicId = randomUUID(),
      id = randomUUID(),
      chunkId = randomUUID();
    const fixtureIds: string[] = [];
    const fixtureTopics: string[] = [];
    const embedding = {
      embedding: JSON.stringify(Array<number>(512).fill(0.02)),
      embedding_provider: 'bedrock',
      embedding_model: 'unit',
      embedding_space_id: 'integration',
      embedding_dimensions: 512,
    };
    let app: INestApplication, server: Server, db: Database;
    const headers = { authorization: 'Bearer test' };
    beforeAll(async () => {
      const module = await Test.createTestingModule({
        controllers: [
          QuestionsController,
          TopicsController,
          DocumentsController,
          JobsController,
        ],
        providers: [
          AccessGuard,
          Database,
          QuestionsService,
          QuestionsRepository,
          Duplicates,
          TopicsService,
          TopicsRepository,
          DocumentsService,
          DocumentsRepository,
          JobsService,
          JobsRepository,
          { provide: Storage, useValue: {} },
          {
            provide: Models,
            useValue: {
              embed: jest.fn().mockResolvedValue({
                vector: Array<number>(512).fill(0.02),
                provider: 'bedrock',
                model: 'unit',
                spaceId: 'integration',
                dimensions: 512,
              }),
              structured: jest.fn().mockResolvedValue({
                value: {
                  eligible: true,
                  questions: [],
                  results: [{ index: 0, supported: true }],
                },
              }),
            },
          },
        ],
      }).compile();
      app = module.createNestApplication();
      await app.init();
      server = app.getHttpServer() as Server;
      db = app.get(Database);
      jest
        .spyOn(global, 'fetch')
        .mockImplementation(async () => Response.json(actor));
      await db.write(async (trx) => {
        await trx('ai.topics').insert({ id: topicId, name: topicId });
        await trx('ai.documents').insert({
          id: documentId,
          content_hash: digest(documentId),
          file_name: 'lesson.pdf',
          s3_key: documentId,
          mime_type: 'application/pdf',
          file_size: 100,
          page_count: 1,
          processing_status: 2,
          metadata: { topicIds: [topicId] },
        });
        await trx('ai.document_access').insert({
          id: randomUUID(),
          document_id: documentId,
          organisation_id: org,
          uploaded_by: actor.userId,
          file_name: 'lesson.pdf',
        });
        await trx('ai.document_chunks').insert({
          id: chunkId,
          document_id: documentId,
          chunk_type: 'text',
          chunk_index: 0,
          page_number: 1,
          content: 'Four plus four is eight.',
          ...embedding,
        });
        await trx('ai.questions').insert({
          id,
          ...embedding,
          question: 'What is four plus four?',
          answer: 'Eight',
          question_type: 5,
          difficulty: 'easy',
          grade_level: '2',
          language: 'en',
          organisation_id: org,
          verification_status: 1,
          origin: 'teacher-created',
          content_hash: digest(id),
          metadata: { educationallyEligible: true },
        });
        await trx('ai.question_topics').insert({
          question_id: id,
          topic_id: topicId,
        });
        await trx('ai.question_documents').insert({
          question_id: id,
          document_id: documentId,
          sources: JSON.stringify([{ chunkId, page: 1 }]),
          verification_status: 1,
        });
      });
    });
    afterAll(async () => {
      jest.restoreAllMocks();
      if (db)
        await db.write(async (trx) => {
          await trx('ai.generation_jobs').where({ organisation_id: org }).del();
          await trx('ai.questions')
            .where({ organisation_id: org })
            .orWhereIn('id', fixtureIds)
            .del();
          await trx('ai.documents').where({ id: documentId }).del();
          await trx('ai.topics').whereIn('id', fixtureTopics).del();
          await trx('ai.topics').where({ id: topicId }).del();
        });
      await app?.close();
    });
    it('requires a specific equivalent topic and a related passage for cross-document candidates', async () => {
      const target = randomUUID(),
        equivalent = randomUUID(),
        broad = randomUUID();
      fixtureTopics.push(target, equivalent, broad);
      const good = randomUUID(),
        geography = randomUUID(),
        node = randomUUID();
      const criteria = {
        documentIds: [documentId],
        topicIds: [target, broad],
        gradeLevel: 'fixture',
        questionType: 'short-answer' as const,
        difficulty: 'easy' as const,
        language: 'en',
        count: 3,
      };
      await db.write(async (trx) => {
        await trx('ai.topics').insert([
          { id: target, parent_id: topicId, name: "Ohm's Law", ...embedding },
          {
            id: equivalent,
            parent_id: topicId,
            name: 'Current–voltage relationship',
            ...embedding,
          },
          { id: broad, parent_id: topicId, name: 'Science', ...embedding },
        ]);
        await trx('ai.questions').insert(
          [
            [good, 'Calculate the current from voltage and resistance.'],
            [geography, 'Identify the longest river.'],
            [node, 'Describe the Node.js event loop.'],
          ].map(([qid, question]) => ({
            id: qid,
            question,
            answer: 'fixture',
            origin: 'teacher-created',
            organisation_id: org,
            content_hash: digest(qid),
            verification_status: 1,
            metadata: { educationallyEligible: true },
            grade_level: 'fixture',
            question_type: 5,
            difficulty: 'easy',
            language: 'en',
            ...embedding,
            ...(qid === node
              ? { embedding: JSON.stringify(Array<number>(512).fill(-0.02)) }
              : {}),
          })),
        );
        await trx('ai.question_topics').insert([
          { question_id: good, topic_id: equivalent },
          { question_id: geography, topic_id: broad },
          { question_id: node, topic_id: equivalent },
        ]);
      });
      const candidates = await app
        .get(QuestionsRepository)
        .crossDocumentCandidates(org, criteria, criteria.topicIds, [], 3);
      expect(candidates.map((q) => q.id)).toEqual([good]);
    });

    it('lists accessible evidence, polls and retries jobs, edits and reviews within an organisation', async () => {
      const api = request(server);
      const criteria = {
        documentIds: [documentId],
        topicIds: [topicId],
        questionType: 'short-answer',
        difficulty: 'easy',
        gradeLevel: '2',
        language: 'en',
        count: 1,
      };
      const generated = await api
        .post('/ai/questions/generate')
        .set(headers)
        .send(criteria)
        .expect(200);
      expect(generated.body).toEqual({
        questions: [
          expect.objectContaining({
            id,
            answer: 'Eight',
            correctOptions: [],
            topics: [{ id: topicId, name: topicId }],
            sources: [
              {
                documentId,
                documentName: 'lesson.pdf',
                chunkId,
                pageNumber: 1,
              },
            ],
            created_at: expect.any(String),
            updated_at: expect.any(String),
          }),
        ],
      });
      await api
        .post('/ai/questions/generate')
        .set(headers)
        .send({ ...criteria, questionType: ['mcq'] })
        .expect(400);
      const queued = await api
        .post('/ai/questions/generate')
        .set(headers)
        .send({ ...criteria, count: 2 })
        .expect(202);
      const { jobId } = z.object({ jobId: z.uuid() }).parse(queued.body);
      await api
        .get('/ai/jobs/' + jobId)
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            result: {
              requestedCount: 2,
              reusedCount: 1,
              totalAvailable: 1,
              questionIds: [id],
            },
          }),
        );
      await db.write((trx) =>
        trx('ai.generation_jobs').where({ id: jobId }).update({ status: 3 }),
      );
      await api
        .post('/ai/jobs/' + jobId + '/retry')
        .set(headers)
        .expect(201);
      await api
        .post('/ai/jobs/' + jobId + '/retry')
        .set(headers)
        .expect(409);
      const list = await api
        .get('/ai/questions')
        .set(headers)
        .query({ documentId, topicId, keyword: 'Eight' })
        .expect(200)
        .expect('x-total-count', '1');
      expect(list.body).toEqual([
        expect.objectContaining({
          id,
          topics: [{ id: topicId, name: topicId }],
          sources: [
            { documentId, documentName: 'lesson.pdf', chunkId, pageNumber: 1 },
          ],
        }),
      ]);
      await api
        .get('/ai/questions/' + id)
        .set(headers)
        .expect(200)
        .expect((r) => expect([r.body]).toEqual(list.body));
      await api
        .get('/ai/documents/' + documentId + '/status')
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            verifiedQuestions: 1,
            totalQuestions: 1,
            generationAvailable: true,
          }),
        );
      await api
        .get('/ai/topics')
        .query({ documentId })
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toEqual([expect.objectContaining({ id: topicId })]),
        );
      actor.permissions = ['ai_read', 'ai_verify'];
      await api
        .get('/ai/documents/' + documentId + '/status')
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            verifiedQuestions: 1,
            totalQuestions: 1,
            generationAvailable: false,
          }),
        );
      actor.permissions = ['ai_read'];
      await api
        .get('/ai/questions/' + id)
        .set(headers)
        .expect(200)
        .expect((r) => expect(r.body).not.toHaveProperty('answer'));
      await api
        .post('/ai/questions/' + id + '/verify')
        .set(headers)
        .send({ status: 2 })
        .expect(403);
      actor.permissions = ['ai_manage', 'ai_read', 'ai_verify'];
      await api
        .patch('/ai/questions/' + id)
        .set(headers)
        .send({ answer: '8', difficulty: 'medium' })
        .expect(200);
      await api
        .get('/ai/questions/' + id)
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            answer: '8',
            difficulty: 'medium',
            verification_status: 0,
          }),
        );
      await api
        .post('/ai/questions/' + id + '/verify')
        .set(headers)
        .send({ status: 1 })
        .expect(201);
      const source = await db.tenant(org, (trx) =>
        trx('ai.question_documents')
          .where('question_id', id)
          .first<{ verification_status: number }>('verification_status'),
      );
      expect(source?.verification_status).toBe(0);
      actor.organisationId = randomUUID();
      await api
        .get('/ai/questions/' + id)
        .set(headers)
        .expect(404);
      await api
        .get('/ai/documents/' + documentId + '/status')
        .set(headers)
        .expect(404);
      await api
        .get('/ai/jobs/' + jobId)
        .set(headers)
        .expect(404);
    });

    it('resumes a failed job from its committed questions and completes with a partial result', async () => {
      actor.organisationId = org;
      actor.permissions = ['ai_read', 'ai_manage'];
      const api = request(server);
      const criteria = {
        topicIds: [topicId],
        questionType: 'numerical',
        difficulty: 'hard',
        gradeLevel: '3',
        language: 'en',
        count: 2,
        idempotencyKey: randomUUID(),
      };
      const queued = await api
        .post('/ai/questions/generate')
        .set(headers)
        .send(criteria)
        .expect(202);
      const { jobId } = z.object({ jobId: z.uuid() }).parse(queued.body);
      await api
        .post('/ai/questions/generate')
        .set(headers)
        .send(criteria)
        .expect(202, { jobId });
      const jobs = app.get(JobsRepository);
      const service = app.get(QuestionsService);
      const first = await jobs.claim(jobId);
      if (typeof first === 'string') throw new Error('Job was not claimed');
      expect(await jobs.claim(jobId)).toBe('busy');
      const generate = jest.mocked(app.get(Models).structured);
      generate
        .mockResolvedValueOnce({
          model: 'test',
          inputTokens: 1,
          outputTokens: 1,
          value: {
            questions: [
              {
                question: 'What is nine cubed?',
                answer: '729',
                explanation: '9 × 9 × 9',
                chunkIds: [],
                topicIds: [topicId],
                correctOptions: [],
                options: [],
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          model: 'test',
          inputTokens: 1,
          outputTokens: 1,
          value: { results: [{ index: 0, supported: true }] },
        })
        .mockRejectedValueOnce(
          new UnprocessableEntityException('Provider failed'),
        );
      await expect(service.generate(first.job, first.lease)).rejects.toThrow(
        'Provider failed',
      );
      const usage = {
        modelId: null,
        models: [],
        estimatedUsd: 0,
        inputTokens: 0,
        outputTokens: 0,
      };
      await jobs.finish(
        first.job,
        first.lease,
        { ...usage, result: null, error: new UnprocessableEntityException() },
        'Provider failed',
      );
      const failed = await api
        .get('/ai/jobs/' + jobId)
        .set(headers)
        .expect(200);
      const {
        result: { questionIds },
      } = z
        .object({
          status: z.literal(3),
          result: z.object({
            generatedCount: z.literal(1),
            questionIds: z.array(z.uuid()).length(1),
          }),
        })
        .parse(failed.body);
      await api
        .post('/ai/jobs/' + jobId + '/retry')
        .set(headers)
        .expect(201);
      const second = await jobs.claim(jobId);
      if (typeof second === 'string') throw new Error('Retry was not claimed');
      generate.mockResolvedValueOnce({
        model: 'test',
        inputTokens: 1,
        outputTokens: 1,
        value: { questions: [] },
      });
      const result = await service.generate(second.job, second.lease);
      await jobs.finish(second.job, second.lease, { ...usage, result });
      expect(result).toMatchObject({
        requestedCount: 2,
        generatedCount: 1,
        reusedCount: 0,
        totalAvailable: 1,
        questionIds,
        partialCompletionReason: expect.any(String),
      });
      await api
        .get('/ai/jobs/' + jobId)
        .set(headers)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({
            status: 2,
            completed_at: expect.any(String),
            result,
          }),
        );
    });

    it('reuses a grounded shared NCERT question through a second institute’s grant on the deduplicated document', async () => {
      const otherOrg = randomUUID();
      const sharedId = randomUUID();
      fixtureIds.push(sharedId);
      await db.write(async (trx) => {
        await trx('ai.document_access').insert({
          id: randomUUID(),
          document_id: documentId,
          organisation_id: otherOrg,
          uploaded_by: actor.userId,
          file_name: 'NCERT.pdf',
        });
        await trx('ai.questions').insert({
          id: sharedId,
          visibility: 'shared',
          organisation_id: null,
          origin: 'document-generated',
          question: 'What is four plus four?',
          answer: 'Eight',
          metadata: { educationallyEligible: true },
          question_type: 5,
          grade_level: 'NCERT',
          language: 'en',
          difficulty: 'easy',
          verification_status: 1,
          content_hash: digest(sharedId),
          ...embedding,
        });
        await trx('ai.question_documents').insert({
          question_id: sharedId,
          document_id: documentId,
          verification_status: 1,
          sources: JSON.stringify([{ chunkId, page: 1 }]),
        });
      });
      const result = await app.get(QuestionsService).request(
        { ...actor, organisationId: otherOrg },
        {
          documentIds: [documentId],
          topicIds: [],
          gradeLevel: 'NCERT',
          questionType: 'short-answer',
          difficulty: 'easy',
          language: 'en',
          count: 1,
        },
      );
      expect(result).toMatchObject({ questions: [{ id: sharedId }] });
    });

    it('updates educational eligibility via PostgreSQL UNNEST while preserving concurrency, visibility, and tenant isolation', async () => {
      const repo = app.get(QuestionsRepository);
      const models = app.get<{ structured: jest.Mock }>(Models);
      const otherOrg = randomUUID();
      const qEligible = randomUUID();
      const qRevoked = randomUUID();
      const qConcurrent = randomUUID();
      const qCrossTenantPrivate = randomUUID();
      const qShared = randomUUID();
      fixtureIds.push(qCrossTenantPrivate, qShared);

      await db.write(async (trx) => {
        await trx('ai.questions').insert([
          {
            id: qEligible,
            organisation_id: org,
            visibility: 'organisation-private',
            origin: 'teacher-created',
            question: 'Eligible org question',
            answer: '42',
            explanation: 'Exp',
            options: JSON.stringify(['42']),
            question_type: 1,
            difficulty: 'easy',
            grade_level: '10',
            language: 'en',
            verification_status: 1,
            content_hash: digest(['eligible', qEligible]),
            metadata: {},
          },
          {
            id: qRevoked,
            organisation_id: org,
            visibility: 'organisation-private',
            origin: 'teacher-created',
            question: 'Revoked question',
            answer: '0',
            explanation: 'Exp',
            options: JSON.stringify(['0']),
            question_type: 1,
            difficulty: 'easy',
            grade_level: '10',
            language: 'en',
            verification_status: 1,
            content_hash: digest(['revoked', qRevoked]),
            metadata: {},
          },
          {
            id: qConcurrent,
            organisation_id: org,
            visibility: 'organisation-private',
            origin: 'teacher-created',
            question: 'Concurrently modified question',
            answer: '1',
            explanation: 'Exp',
            options: JSON.stringify(['1']),
            question_type: 1,
            difficulty: 'easy',
            grade_level: '10',
            language: 'en',
            verification_status: 1,
            content_hash: digest(['concurrent', qConcurrent]),
            metadata: {},
          },
          {
            id: qCrossTenantPrivate,
            organisation_id: otherOrg,
            visibility: 'organisation-private',
            origin: 'teacher-created',
            question: 'Other org private question',
            answer: '2',
            explanation: 'Exp',
            options: JSON.stringify(['2']),
            question_type: 1,
            difficulty: 'easy',
            grade_level: '10',
            language: 'en',
            verification_status: 1,
            content_hash: digest(['private', qCrossTenantPrivate]),
            metadata: {},
          },
          {
            id: qShared,
            organisation_id: null,
            origin: 'teacher-created',
            visibility: 'shared',
            question: 'Shared question',
            answer: '3',
            explanation: 'Exp',
            options: JSON.stringify(['3']),
            question_type: 1,
            difficulty: 'easy',
            grade_level: '10',
            language: 'en',
            verification_status: 1,
            content_hash: digest(['shared', qShared]),
            metadata: {},
          },
        ]);
      });

      const inserted = await db.write(async (trx) =>
        trx('ai.questions')
          .whereIn('id', [
            qEligible,
            qRevoked,
            qConcurrent,
            qCrossTenantPrivate,
            qShared,
          ])
          .select('*'),
      );

      models.structured.mockResolvedValueOnce({
        value: {
          eligibleIds: [qEligible, qConcurrent, qCrossTenantPrivate, qShared],
        },
      });

      const rowsForBatch = inserted.map((r) =>
        r.id === qConcurrent
          ? {
              ...r,
              updated_at: new Date(new Date(r.updated_at).getTime() - 10_000),
            }
          : r,
      );

      const eligible = await (
        repo as unknown as {
          educationallyEligible: (
            o: string,
            rows: unknown[],
          ) => Promise<Array<{ id: string }>>;
        }
      ).educationallyEligible(org, rowsForBatch);

      expect(eligible.map((r) => r.id).sort()).toEqual(
        [qEligible, qShared].sort(),
      );

      const after = await db.write(async (trx) =>
        trx('ai.questions')
          .whereIn('id', [
            qEligible,
            qRevoked,
            qConcurrent,
            qCrossTenantPrivate,
            qShared,
          ])
          .select('id', 'metadata'),
      );
      const byId = new Map(after.map((r) => [r.id, r.metadata]));
      expect(byId.get(qEligible)?.educationallyEligible).toBe(true);
      expect(byId.get(qShared)?.educationallyEligible).toBe(true);
      expect(byId.get(qRevoked)?.educationallyEligible).toBe(false);
      expect(byId.get(qConcurrent)?.educationallyEligible).toBeUndefined();
      expect(
        byId.get(qCrossTenantPrivate)?.educationallyEligible,
      ).toBeUndefined();
    });
  },
);
