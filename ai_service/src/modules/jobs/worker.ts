import { withJobUsage } from '../providers/usage';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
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
import { ProcessingService } from '../processing/processing.service';
import { QuestionsService } from '../questions/questions.service';
import { config, required } from '../common/config';
import type { Job, Chunk } from '../common/contracts';
import { Database } from '../common/database';
import { TopicsService } from '../topics/topics.service';
import { Models } from '../providers/models';
import { ensureLease } from '../questions/questions.repository';
@Injectable()
export class Worker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly sqs = new SQSClient({ region: config.AI_REGION });
  private loops: Promise<void>[] = [];
  private stopping = false;
  private readonly log = new Logger('AiWorker');
  constructor(
    private readonly jobs: JobsService,
    private readonly processing: ProcessingService,
    private readonly questions: QuestionsService,
    private readonly db: Database,
    private readonly topics: TopicsService,
    private readonly models: Models,
  ) {}
  onApplicationBootstrap(): void {
    if (config.AI_WORKER_ENABLED === 'true') {
      required(config.AI_QUEUE_URL, 'AI_QUEUE_URL');
      this.loops = Array.from({ length: config.AI_WORKERS }, () => this.loop());
    }
  }
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await Promise.all(this.loops);
    this.sqs.destroy();
  }
  private async loop(): Promise<void> {
    const QueueUrl = config.AI_QUEUE_URL;
    while (!this.stopping) {
      try {
        for (const id of await this.jobs.dispatchable())
          await this.sqs.send(
            new SendMessageCommand({
              QueueUrl,
              MessageBody: JSON.stringify({ id }),
            }),
          );
        const batch = await this.sqs.send(
          new ReceiveMessageCommand({
            QueueUrl,
            WaitTimeSeconds: 5,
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
          if (claimed === 'busy' || claimed === 'failed') continue;
          if (claimed !== 'finished') {
            const { job, lease } = claimed;
            const timer = setInterval(() => {
              void this.jobs
                .heartbeat(id, lease)
                .then(async (active) => {
                  if (active)
                    await this.sqs.send(
                      new ChangeMessageVisibilityCommand({
                        QueueUrl,
                        ReceiptHandle: receipt,
                        VisibilityTimeout: config.AI_LEASE_SECONDS,
                      }),
                    );
                })
                .catch(() =>
                  this.log.warn({ event: 'heartbeat_failed', jobId: id }),
                );
            }, config.AI_LEASE_SECONDS * 300);
            try {
              const result = await withJobUsage(() => this.execute(job, lease));
              await this.jobs.finish(job, lease, result);
            } catch (err) {
              const errorName =
                err instanceof Error ? err.name : 'ProcessingFailed';
              this.log.warn({
                event: 'job_failed',
                jobId: id,
                jobType: job.job_type,
                type: errorName,
              });
              await this.jobs.finish(job, lease, null, errorName);
              continue;
            } finally {
              clearInterval(timer);
            }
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
      const chunks = await this.db.tenant(job.organisation_id, (trx) =>
        trx<Chunk>('ai.document_chunks')
          .where('document_id', job.document_id)
          .modify((q) => {
            if (cursor) q.where('id', '>', cursor);
          })
          .select('id', 'content')
          .orderBy('id')
          .limit(16),
      );
      if (!chunks.length) break;
      for (const chunk of chunks) {
        if (job.job_type === 'embedding-generation') {
          const embedding = JSON.stringify(
            await this.models.embed(chunk.content),
          );
          await this.db.write(async (trx) => {
            await ensureLease(trx, job, lease);
            await trx('ai.document_chunks')
              .where({ id: chunk.id })
              .update({ embedding, updated_at: trx.fn.now() });
          });
        } else if (sample.length < 8) sample.push(chunk.content.slice(0, 400));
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
