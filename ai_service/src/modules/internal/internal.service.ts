import { loadRegistry } from '../providers/registry';
import { deadline } from '../common/deadline';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { config } from '../common/config';
import type { ClaimResult } from '../common/contracts';
import { JobsService } from '../jobs/jobs.service';
import { ProcessingRepository } from '../processing/processing.repository';
import { DailyAccounting, inferenceActor } from '../providers/accounting';
import { withJobUsage } from '../providers/usage';
import { TopicsService } from '../topics/topics.service';

export const leaseSchema = z.strictObject({
  lease: z.uuid(),
});

export const reserveUsageSchema = leaseSchema.extend({
  seq: z.number().int().positive(),
  model: z.string().min(1).max(256),
  inputTokens: z.number().int().nonnegative().max(10000000),
  outputTokens: z.number().int().nonnegative().max(10000000),
});
export const settleUsageSchema = reserveUsageSchema;
export const persistChunksSchema = z.strictObject({
  lease: z.uuid(),
  page: z.number().int().positive().max(config.AI_MAX_PAGES),
  nextChunkIndex: z.number().int().nonnegative(),
  totalPages: z.number().int().positive().max(config.AI_MAX_PAGES).optional(),
  chunks: z
    .array(
      z.strictObject({
        id: z.uuid(),
        chunk_index: z.number().int().nonnegative(),
        content: z.string().min(1).max(config.AI_CHUNK_SIZE),
        chunk_type: z.enum(['text', 'image', 'table', 'mixed']),
        page_number: z.number().int().positive(),
        metadata: z
          .strictObject({
            imageKey: z.string().max(160).optional(),
            chapter: z.string().max(120).optional(),
            section: z.string().max(120).optional(),
            heading: z.string().max(120).optional(),
          })
          .default({}),
        embedding: z.array(z.number().finite()).length(512),
        embedding_provider: z.string().min(1).max(256),
        embedding_model: z.string().min(1).max(256),
        embedding_space_id: z.string().min(1).max(256),
        embedding_dimensions: z.literal(512),
      }),
    )
    .max(128),
});

export const progressSchema = z.strictObject({
  lease: z.uuid(),
  stage: z.enum([
    'queued',
    'downloading',
    'extracting',
    'transcribing',
    'embedding',
    'persisting',
    'topics',
    'completed',
    'failed',
  ]),
  totalPages: z.number().int().positive().max(config.AI_MAX_PAGES).nullable(),
  processedPages: z.number().int().nonnegative().max(config.AI_MAX_PAGES),
  generatedChunks: z.number().int().nonnegative(),
});

export const identifyTopicsSchema = z.strictObject({
  lease: z.uuid(),
  deadlineMs: z.number().int().positive(),
});

const usageSummarySchema = z.strictObject({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  modelId: z.string().max(256).nullable(),
  models: z.array(z.string().max(256)).max(32),
  estimatedUsd: z.number().nonnegative().nullable(),
});

export const completeJobSchema = z.strictObject({
  lease: z.uuid(),
  result: z.strictObject({
    pageCount: z.number().int().positive(),
    chunkCount: z.number().int().positive(),
    topicIds: z.array(z.uuid()).max(32),
    metrics: z
      .strictObject({
        totalMs: z.number().int().nonnegative(),
        downloadMs: z.number().int().nonnegative().optional(),
        extractionMs: z.number().int().nonnegative(),
        visualTranscriptionMs: z.number().int().nonnegative(),
        embeddingMs: z.number().int().nonnegative(),
        persistenceMs: z.number().int().nonnegative(),
        topicIdentificationMs: z.number().int().nonnegative(),
        providerRequests: z.number().int().nonnegative().optional(),
        embeddingRequests: z.number().int().nonnegative().optional(),
        inferenceRequests: z.number().int().nonnegative().optional(),
        inputTokens: z.number().int().nonnegative().optional(),
        outputTokens: z.number().int().nonnegative().optional(),
        estimatedUsd: z.number().nonnegative().optional(),
      })
      .optional(),
  }),
  usage: usageSummarySchema,
});

export const failJobSchema = z.strictObject({
  lease: z.uuid(),
  errorMessage: z.string().trim().min(1).max(1000),
  permanent: z.boolean().optional(),
  usage: usageSummarySchema,
});

@Injectable()
export class InternalService {
  constructor(
    private readonly jobs: JobsService,
    private readonly processingRepo: ProcessingRepository,
    private readonly accounting: DailyAccounting,
    private readonly topics: TopicsService,
  ) {}

  async claim(jobId: string): Promise<ClaimResult> {
    const claimed = await this.jobs.claim(jobId, true);
    if (claimed === 'finished' || claimed === 'failed' || claimed === 'busy') {
      return { status: claimed };
    }
    if (claimed.job.job_type !== 'document-ingestion') {
      await this.jobs.releaseLease(jobId, claimed.lease).catch(() => undefined);
      throw new BadRequestException(
        'Internal ingestion worker only supports document-ingestion jobs',
      );
    }
    if (!claimed.job.document_id) {
      throw new NotFoundException('Document missing on ingestion job');
    }
    const doc = await this.processingRepo.findDocumentById(
      claimed.job.document_id,
    );
    if (!doc) {
      throw new NotFoundException('Document not found');
    }
    return {
      status: 'claimed',
      job: claimed.job,
      document: doc,
      lease: claimed.lease,
    };
  }

  async heartbeat(
    jobId: string,
    input: z.infer<typeof leaseSchema>,
  ): Promise<{ active: boolean }> {
    const updated = await this.jobs.heartbeat(jobId, input.lease);
    if (!updated) {
      throw new ConflictException('Job lease expired');
    }
    return { active: true };
  }

  async reserveUsage(
    jobId: string,
    input: z.infer<typeof reserveUsageSchema>,
  ): Promise<{ reserved: boolean }> {
    await this.accounting.meter({ ...input, jobId, channel: 'lambda' }, false);
    return { reserved: true };
  }

  async settleUsage(
    jobId: string,
    input: z.infer<typeof settleUsageSchema>,
  ): Promise<{ settled: boolean }> {
    await this.accounting.meter({ ...input, jobId, channel: 'lambda' }, true);
    return { settled: true };
  }

  async persistChunks(
    jobId: string,
    input: z.infer<typeof persistChunksSchema>,
  ): Promise<{ saved: number; page: number; nextChunkIndex: number }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    const route = loadRegistry();
    const space = route.models[route.routes.embedding![0]].spaceId;
    for (const [i, c] of input.chunks.entries()) {
      if (
        c.page_number !== input.page ||
        c.chunk_index !== input.nextChunkIndex - input.chunks.length + i ||
        c.embedding_space_id !== space ||
        !route.routes.embedding!.some(
          (k) =>
            route.models[k].provider === c.embedding_provider &&
            route.models[k].id === c.embedding_model,
        ) ||
        (c.metadata.imageKey &&
          !c.metadata.imageKey.startsWith('images/' + job.document_id + '/'))
      )
        throw new BadRequestException('Invalid ingestion chunk provenance');
    }
    const rows = input.chunks.map((chunk) => ({
      id: chunk.id,
      document_id: job.document_id,
      chunk_index: chunk.chunk_index,
      content: chunk.content,
      chunk_type: chunk.chunk_type,
      page_number: chunk.page_number,
      metadata: chunk.metadata,
      embedding: JSON.stringify(chunk.embedding),
      embedding_provider: chunk.embedding_provider,
      embedding_model: chunk.embedding_model,
      embedding_space_id: chunk.embedding_space_id,
      embedding_dimensions: chunk.embedding_dimensions,
    }));
    await this.processingRepo.savePageChunksAndCheckpoint(
      job,
      input.lease,
      rows,
      input.page,
      input.nextChunkIndex,
      input.totalPages,
    );
    return {
      saved: rows.length,
      page: input.page,
      nextChunkIndex: input.nextChunkIndex,
    };
  }

  async reportProgress(
    jobId: string,
    input: z.infer<typeof progressSchema>,
  ): Promise<{ updated: boolean }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await this.processingRepo.updateProgress(job, input.lease, {
      stage: input.stage,
      totalPages: input.totalPages,
      processedPages: input.processedPages,
      generatedChunks: input.generatedChunks,
    });
    return { updated: true };
  }

  async identifyTopics(
    jobId: string,
    input: z.infer<typeof identifyTopicsSchema>,
  ): Promise<{
    topicIds: string[];
    inputTokens: number;
    outputTokens: number;
    modelId: string | null;
    estimatedUsd: number | null;
  }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    if (!job.document_id)
      throw new ConflictException('Missing ingestion document');
    const sample = await this.processingRepo.sampleDocumentChunks(
      job.document_id,
      config.AI_TOPIC_SAMPLE_CHARS,
      Number(job.configuration.nextChunkIndex),
    );
    if (!sample) {
      return {
        topicIds: [],
        inputTokens: 0,
        outputTokens: 0,
        modelId: null,
        estimatedUsd: null,
      };
    }
    const cached = await this.processingRepo.beginTopics(job, input.lease);
    if (cached)
      return {
        topicIds: cached,
        inputTokens: 0,
        outputTokens: 0,
        modelId: null,
        estimatedUsd: null,
      };
    const outcome = await deadline.run(
      Math.min(input.deadlineMs, Date.now() + 900000),
      () =>
        inferenceActor.run(
          {
            userId: job.requested_by,
            organisationId: job.organisation_id,
            ingestion: { jobId, lease: input.lease, seq: 0 },
          },
          () =>
            withJobUsage(
              async () => ({
                topicIds: await this.topics.identify(
                  job.organisation_id,
                  sample,
                ),
              }),
              Number(job.input_tokens ?? 0) + Number(job.output_tokens ?? 0),
              Number(job.estimated_usd ?? 0),
            ),
        ),
    );
    if (outcome.error) {
      if (outcome.error instanceof HttpException) throw outcome.error;
      throw outcome.error instanceof Error
        ? outcome.error
        : new Error('Topic identification failed');
    }
    const topicIds = (outcome.result?.topicIds as string[] | undefined) ?? [];
    await this.processingRepo.finishTopics(job, input.lease, topicIds);
    return {
      topicIds,
      inputTokens: outcome.inputTokens,
      outputTokens: outcome.outputTokens,
      modelId: outcome.modelId,
      estimatedUsd: outcome.estimatedUsd,
    };
  }

  async release(
    jobId: string,
    input: z.infer<typeof leaseSchema>,
  ): Promise<{ released: boolean }> {
    await this.jobs.continueIngestion(jobId, input.lease);
    return { released: true };
  }

  async complete(
    jobId: string,
    input: z.infer<typeof completeJobSchema>,
  ): Promise<{ completed: boolean }> {
    if (await this.jobs.applied(jobId, input.lease, 'complete'))
      return { completed: true };
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    if (
      input.result.pageCount !== Number(job.configuration.lastProcessedPage) ||
      input.result.chunkCount !== Number(job.configuration.nextChunkIndex)
    )
      throw new ConflictException(
        'Completion differs from persisted checkpoint',
      );
    await this.jobs.finish(job, input.lease, {
      result: {
        ...input.result,
        inputTokens: Number(job.input_tokens ?? 0),
        outputTokens: Number(job.output_tokens ?? 0),
        modelId: input.usage.modelId,
        models: input.usage.models,
        estimatedUsd: Number(job.estimated_usd ?? 0),
      },
      inputTokens: 0,
      outputTokens: 0,
      modelId: input.usage.modelId,
      models: input.usage.models,
      estimatedUsd: 0,
    });
    return { completed: true };
  }

  async fail(
    jobId: string,
    input: z.infer<typeof failJobSchema>,
  ): Promise<{ failed: boolean }> {
    if (await this.jobs.applied(jobId, input.lease, 'fail'))
      return { failed: true };
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await this.jobs.finish(
      job,
      input.lease,
      {
        result: null,
        inputTokens: 0,
        outputTokens: 0,
        modelId: input.usage.modelId,
        models: input.usage.models,
        estimatedUsd: 0,
        error: input.permanent
          ? new HttpException(input.errorMessage, 400)
          : new Error(input.errorMessage),
      },
      input.errorMessage,
    );
    return { failed: true };
  }
}
