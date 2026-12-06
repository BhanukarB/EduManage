import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { config } from '../common/config';
import type { Job } from '../common/contracts';

@Injectable()
export class QueuePublisher implements OnModuleDestroy {
  private readonly sqs = new SQSClient({
    region: config.AI_QUEUE_REGION ?? config.AI_REGION,
  });
  private readonly log = new Logger('AiQueuePublisher');

  queueUrlFor(jobType?: Job['job_type']): string | undefined {
    if (jobType === 'document-ingestion') {
      return (
        config.AI_INGESTION_QUEUE_URL ??
        (config.AI_WORKER_ENABLED === 'true' ? config.AI_QUEUE_URL : undefined)
      );
    }
    return config.AI_QUEUE_URL;
  }

  async publish(jobId: string, jobType?: Job['job_type']): Promise<boolean> {
    const queueUrl = this.queueUrlFor(jobType);
    if (!queueUrl) return false;
    try {
      await this.sqs.send(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: JSON.stringify({ id: jobId }),
        }),
      );
      return true;
    } catch (error) {
      this.log.warn({
        event: 'sqs_publish_failed',
        jobId,
        jobType,
        type: error instanceof Error ? error.name : 'unknown',
      });
      return false;
    }
  }

  onModuleDestroy(): void {
    this.sqs.destroy();
  }
}
