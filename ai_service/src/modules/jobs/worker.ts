import { inferenceActor } from '../providers/accounting';
import {
  HttpException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
  Optional,
} from '@nestjs/common';
import {
  SQSClient,
  SendMessageCommand,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  ChangeMessageVisibilityCommand,
} from '@aws-sdk/client-sqs';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { JobsService } from './jobs.service';
import { JobsRepository } from './jobs.repository';
import { QueuePublisher } from './queue';
import { ProcessingService } from '../processing/processing.service';
import { QuestionsService } from '../questions/questions.service';
import { config, required } from '../common/config';
import type { Job } from '../common/contracts';
import { TopicsService } from '../topics/topics.service';
import { Models } from '../providers/models';
import { InferenceFailureException } from '../providers/model-router';
import { withJobUsage } from '../providers/usage';

export function describeJobFailure(error: unknown): string {
  if (error instanceof InferenceFailureException) {
    switch (error.reason) {
      case 'truncated':
        return 'Model output was truncated before completion';
      case 'invalid_output':
        return 'Model returned invalid or malformed structured output';
      case 'transient':
        return 'AI provider temporarily unavailable';
      case 'access':
        return 'AI provider access denied or misconfigured';
      default:
        return error.message;
    }
  }
  if (error instanceof HttpException) {
    return error.message;
  }
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'AI request timed out';
    }
    return error.name || 'Processing failed';
  }
  return 'Processing failed';
}

const SQS_LONG_POLL_SECONDS = 20;
const RECOVERY_SCAN_INTERVAL_MS = 30_000;

@Injectable()
export class Worker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly sqs = new SQSClient({
    region: config.AI_QUEUE_REGION ?? config.AI_REGION,
  });
  private loops: Promise<void>[] = [];
  private stopping = false;
  private readonly shutdownController = new AbortController();
  private readonly log = new Logger('AiWorker');

  constructor(
    private readonly jobs: JobsService,
    private readonly jobsRepo: JobsRepository,
    private readonly processing: ProcessingService,
    private readonly questions: QuestionsService,
    private readonly topics: TopicsService,
    private readonly models: Models,
    @Optional() private readonly queue?: QueuePublisher,
  ) {}

  onApplicationBootstrap(): void {
    if (config.AI_WORKER_ENABLED === 'true') {
      required(config.AI_QUEUE_URL, 'AI_QUEUE_URL');
      this.loops = [
        this.recoveryLoop(config.AI_QUEUE_URL!),
        ...Array.from({ length: config.AI_WORKERS }, () => this.loop()),
      ];
    }
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    this.shutdownController.abort();
    await Promise.all(this.loops);
    this.sqs.destroy();
  }

  private async recoveryLoop(QueueUrl: string): Promise<void> {
    while (!this.stopping) {
      try {
        for (const item of await this.jobs.dispatchable()) {
          if (this.queue) {
            await this.queue.publish(item.id, item.job_type);
          } else {
            await this.sqs.send(
              new SendMessageCommand({
                QueueUrl,
                MessageBody: JSON.stringify({ id: item.id }),
              }),
            );
          }
        }
      } catch (error) {
        this.log.error(error);
      }
      await delay(RECOVERY_SCAN_INTERVAL_MS, undefined, {
        signal: this.shutdownController.signal,
      }).catch(() => undefined);
    }
  }

  private async loop(): Promise<void> {
    const QueueUrl = config.AI_QUEUE_URL;
    while (!this.stopping) {
      try {
        const batch = await this.sqs.send(
          new ReceiveMessageCommand({
            QueueUrl,
            WaitTimeSeconds: SQS_LONG_POLL_SECONDS,
            MaxNumberOfMessages: 1,
            VisibilityTimeout: config.AI_LEASE_SECONDS,
          }),
        );
        for (const message of batch.Messages ?? []) {
          const receipt = message.ReceiptHandle;
          if (!receipt) continue;
          const { id } = z
            .strictObject({ id: z.uuid() })
            .parse(JSON.parse(message.Body ?? '{}'));
          const claimed = await this.jobs.claim(id);
          if (claimed === 'busy') continue;
          if (claimed !== 'finished' && claimed !== 'failed') {
            const { job, lease } = claimed;
            const timer = setInterval(() => {
              void this.jobs
                .heartbeat(id, lease)
                .then(async (active) => {
                  if (active) {
                    await this.sqs.send(
                      new ChangeMessageVisibilityCommand({
                        QueueUrl,
                        ReceiptHandle: receipt,
                        VisibilityTimeout: config.AI_LEASE_SECONDS,
                      }),
                    );
                  }
                })
                .catch(() =>
                  this.log.warn({ event: 'heartbeat_failed', jobId: id }),
                );
            }, config.AI_LEASE_SECONDS * 300);

            let shouldDeleteMessage = true;
            try {
              const outcome = await inferenceActor.run(
                {
                  userId: job.requested_by,
                  organisationId: job.organisation_id,
                },
                () =>
                  withJobUsage(
                    () => this.execute(job, lease),
                    Number(job.input_tokens ?? 0) +
                      Number(job.output_tokens ?? 0),
                    Number(job.estimated_usd ?? 0),
                  ),
              );
              if (outcome.error) {
                const failureReason = describeJobFailure(outcome.error);
                const errorName =
                  outcome.error instanceof Error
                    ? outcome.error.name
                    : 'ProcessingFailed';
                this.log.warn({
                  event: 'job_failed',
                  jobId: id,
                  jobType: job.job_type,
                  type: errorName,
                  reason: failureReason,
                });
                const finished = await this.jobs.finish(
                  job,
                  lease,
                  outcome,
                  failureReason,
                );
                if (finished.status === 0) {
                  shouldDeleteMessage = false;
                  const retryDelaySeconds = Math.min(
                    30,
                    5 * Math.max(1, finished.retryCount),
                  );
                  await this.sqs
                    .send(
                      new ChangeMessageVisibilityCommand({
                        QueueUrl,
                        ReceiptHandle: receipt,
                        VisibilityTimeout: retryDelaySeconds,
                      }),
                    )
                    .catch(() =>
                      this.log.warn({
                        event: 'sqs_retry_visibility_failed',
                        jobId: id,
                      }),
                    );
                }
              } else {
                await this.jobs.finish(job, lease, outcome);
              }
            } finally {
              clearInterval(timer);
            }
            if (!shouldDeleteMessage) continue;
          }
          await this.sqs.send(
            new DeleteMessageCommand({ QueueUrl, ReceiptHandle: receipt }),
          );
        }
      } catch {
        this.log.warn('Queue or persistence unavailable');
        await delay(2000);
      }
    }
  }

  private async execute(
    job: Job,
    lease: string,
  ): Promise<Record<string, unknown>> {
    if (job.job_type === 'question-generation')
      return this.questions.generate(job, lease);
    if (job.job_type === 'document-ingestion')
      return this.processing.process(job, lease);
    if (!job.document_id) throw new Error('Document required');

    let cursor = '';
    const sample: string[] = [];
    for (;;) {
      const chunks = await this.jobsRepo.listChunksBatch(
        job.organisation_id,
        job.document_id,
        cursor,
        16,
      );
      if (!chunks.length) break;
      for (const chunk of chunks) {
        if (job.job_type === 'embedding-generation') {
          const embedding = await this.models.embed('embedding', chunk.content);
          await this.jobsRepo.updateChunkEmbedding(
            job,
            lease,
            chunk.id,
            chunk.content,
            embedding,
          );
        } else if (sample.length < 8) {
          sample.push(chunk.content.slice(0, 400));
        }
      }
      cursor = chunks[chunks.length - 1].id;
    }

    return job.job_type === 'topic-extraction'
      ? {
          topicIds: await this.topics.identify(
            job.organisation_id,
            sample.join('\n'),
          ),
        }
      : { documentId: job.document_id };
  }
}
