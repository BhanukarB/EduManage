import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { config } from '../common/config';
import type { ClaimResult, Document } from '../common/contracts';
import { JobsService } from '../jobs/jobs.service';
import { ProcessingRepository } from '../processing/processing.repository';
import { DailyAccounting, inferenceActor } from '../providers/accounting';
import { withJobUsage } from '../providers/usage';
import { TopicsService } from '../topics/topics.service';

export const leaseSchema = z.strictObject({
  lease: z.uuid(),
});

export const reserveUsageSchema = z.strictObject({
  lease: z.uuid(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});

export const settleUsageSchema = z.strictObject({
  lease: z.uuid(),
  reservedInput: z.number().int().nonnegative(),
  reservedOutput: z.number().int().nonnegative(),
  actualInput: z.number().int().nonnegative(),
  actualOutput: z.number().int().nonnegative(),
});

export const persistChunksSchema = z.strictObject({
  lease: z.uuid(),
  page: z.number().int().nonnegative(),
  nextChunkIndex: z.number().int().nonnegative(),
  chunks: z
    .array(
      z.strictObject({
        id: z.uuid(),
        chunk_index: z.number().int().nonnegative(),
        content: z.string().min(1),
        chunk_type: z.enum(['text', 'image', 'table', 'mixed']),
        page_number: z.number().int().positive(),
        metadata: z.record(z.string(), z.unknown()).default({}),
        embedding: z.array(z.number().finite()).length(512),
        embedding_provider: z.string().min(1),
        embedding_model: z.string().min(1),
        embedding_space_id: z.string().min(1),
        embedding_dimensions: z.literal(512),
      }),
    )
    .max(128),
});

export const identifyTopicsSchema = z.strictObject({
  lease: z.uuid(),
  sampleText: z.string().max(16000).optional(),
});

const usageSummarySchema = z.strictObject({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  modelId: z.string().nullable(),
  models: z.array(z.string()),
  estimatedUsd: z.number().nonnegative().nullable(),
});

export const completeJobSchema = z.strictObject({
  lease: z.uuid(),
  result: z.strictObject({
    pageCount: z.number().int().positive(),
    chunkCount: z.number().int().positive(),
    topicIds: z.array(z.uuid()),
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
    const claimed = await this.jobs.claim(jobId);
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
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await inferenceActor.run(
      { userId: job.requested_by, organisationId: job.organisation_id },
      () => this.accounting.reserve(input.inputTokens, input.outputTokens),
    );
    return { reserved: true };
  }

  async settleUsage(
    jobId: string,
    input: z.infer<typeof settleUsageSchema>,
  ): Promise<{ settled: boolean }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await this.accounting.settle(
      job.organisation_id,
      input.reservedInput,
      input.reservedOutput,
      input.actualInput,
      input.actualOutput,
    );
    return { settled: true };
  }

  async persistChunks(
    jobId: string,
    input: z.infer<typeof persistChunksSchema>,
  ): Promise<{ saved: number; page: number; nextChunkIndex: number }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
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
    );
    return {
      saved: rows.length,
      page: input.page,
      nextChunkIndex: input.nextChunkIndex,
    };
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
    let sample = input.sampleText?.trim() ?? '';
    if (!sample && job.document_id) {
      sample = await this.processingRepo.sampleDocumentChunks(
        job.document_id,
        config.AI_TOPIC_SAMPLE_CHARS,
      );
    }
    if (!sample) {
      return {
        topicIds: [],
        inputTokens: 0,
        outputTokens: 0,
        modelId: null,
        estimatedUsd: null,
      };
    }
    const outcome = await inferenceActor.run(
      { userId: job.requested_by, organisationId: job.organisation_id },
      () =>
        withJobUsage(
          async () => ({
            topicIds: await this.topics.identify(job.organisation_id, sample),
          }),
          Number(job.input_tokens ?? 0) + Number(job.output_tokens ?? 0),
          Number(job.estimated_usd ?? 0),
        ),
    );
    if (outcome.error) {
      if (outcome.error instanceof HttpException) throw outcome.error;
      throw outcome.error instanceof Error
        ? outcome.error
        : new Error('Topic identification failed');
    }
    const topicIds = (outcome.result?.topicIds as string[] | undefined) ?? [];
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
    await this.jobs.releaseLease(jobId, input.lease);
    return { released: true };
  }

  async complete(
    jobId: string,
    input: z.infer<typeof completeJobSchema>,
  ): Promise<{ completed: boolean }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await this.jobs.finish(job, input.lease, {
      result: {
        ...input.result,
        inputTokens: input.usage.inputTokens,
        outputTokens: input.usage.outputTokens,
        modelId: input.usage.modelId,
        models: input.usage.models,
        estimatedUsd: input.usage.estimatedUsd,
      },
      inputTokens: input.usage.inputTokens,
      outputTokens: input.usage.outputTokens,
      modelId: input.usage.modelId,
      models: input.usage.models,
      estimatedUsd: input.usage.estimatedUsd,
    });
    return { completed: true };
  }

  async fail(
    jobId: string,
    input: z.infer<typeof failJobSchema>,
  ): Promise<{ failed: boolean }> {
    const job = await this.jobs.findActiveWithLease(jobId, input.lease);
    await this.jobs.finish(
      job,
      input.lease,
      {
        result: null,
        inputTokens: input.usage.inputTokens,
        outputTokens: input.usage.outputTokens,
        modelId: input.usage.modelId,
        models: input.usage.models,
        estimatedUsd: input.usage.estimatedUsd,
        error: input.permanent
          ? new HttpException(input.errorMessage, 400)
          : new Error(input.errorMessage),
      },
      input.errorMessage,
    );
    return { failed: true };
  }
}
