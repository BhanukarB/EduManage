import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { config } from '../common/config';

@Injectable()
export class QueuePublisher implements OnModuleDestroy {
  private readonly sqs = new SQSClient({
    region: config.AI_QUEUE_REGION ?? config.AI_REGION,
  });
  private readonly log = new Logger('AiQueuePublisher');

  async publish(jobId: string): Promise<boolean> {
    if (!config.AI_QUEUE_URL) return false;
    try {
      await this.sqs.send(
        new SendMessageCommand({
          QueueUrl: config.AI_QUEUE_URL,
          MessageBody: JSON.stringify({ id: jobId }),
        }),
      );
      return true;
    } catch (error) {
      this.log.warn({
        event: 'sqs_publish_failed',
        jobId,
        type: error instanceof Error ? error.name : 'unknown',
      });
      return false;
    }
  }

  onModuleDestroy(): void {
    this.sqs.destroy();
  }
}
