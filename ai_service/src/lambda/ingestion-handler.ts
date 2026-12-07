import { deadline, DeadlineReached } from '../modules/common/deadline';
import '../env';
import { HttpException, Logger } from '@nestjs/common';
import type { Context, SQSBatchResponse, SQSEvent } from 'aws-lambda';
import { z } from 'zod';
import { config } from '../modules/common/config';
import { Storage } from '../modules/documents/storage';
import {
  type IngestionOutcome,
  runDocumentIngestion,
} from '../modules/processing/ingestion-pipeline';
import { ModelRouter } from '../modules/providers/model-router';
import { withJobUsage } from '../modules/providers/usage';
import {
  InternalApiClient,
  createHttpUsageAccountant,
} from './internal-client';

const log = new Logger('AiIngestionLambda');
const sqsBodySchema = z.strictObject({ id: z.uuid() });

export interface IngestionLambdaDeps {
  client?: InternalApiClient;
  storage?: Storage;
  createModels?: (
    jobId: string,
    lease: string,
    client: InternalApiClient,
  ) => ModelRouter;
}

export function createIngestionHandler(deps: IngestionLambdaDeps = {}) {
  return async function handler(
    event: SQSEvent,
    context: Context,
  ): Promise<SQSBatchResponse> {
    const hardDeadline = Date.now() + context.getRemainingTimeInMillis() - 500;
    return deadline.run(hardDeadline, async () => {
      const client = deps.client ?? new InternalApiClient();
      const storage = deps.storage ?? new Storage();
      const batchItemFailures: Array<{ itemIdentifier: string }> = [];

      for (const record of event.Records) {
        let jobId: string;
        try {
          jobId = sqsBodySchema.parse(JSON.parse(record.body)).id;
        } catch {
          log.error({
            event: 'invalid_sqs_message',
            messageId: record.messageId,
          });
          continue;
        }

        try {
          const claimed = await client.claim(jobId);

          if (claimed.status === 'busy') {
            batchItemFailures.push({ itemIdentifier: record.messageId });
            continue;
          }
          if (claimed.status !== 'claimed') {
            continue;
          }

          const { job, document, lease } = claimed;
          const models = deps.createModels
            ? deps.createModels(jobId, lease, client)
            : new ModelRouter(
                undefined,
                createHttpUsageAccountant(client, jobId, lease),
              );

          let topicTokens = {
            inputTokens: 0,
            outputTokens: 0,
            estimatedUsd: 0,
            modelId: null as string | null,
          };
          let ingestionOutcome: IngestionOutcome | undefined;

          const timer = setInterval(() => {
            void client.heartbeat(jobId, lease).catch(() => {
              log.warn({ event: 'heartbeat_failed', jobId });
            });
          }, config.AI_LEASE_SECONDS * 300);

          try {
            const workDeadline = hardDeadline - config.AI_LAMBDA_TIME_BUFFER_MS;
            const usageOutcome = await deadline.run(workDeadline, () =>
              withJobUsage(
                async () => {
                  ingestionOutcome = await runDocumentIngestion({
                    job,
                    doc: document,
                    storage,
                    models,
                    sink: {
                      savePageChunksAndCheckpoint: (
                        page,
                        nextChunkIndex,
                        rows,
                        totalPages,
                      ) =>
                        client.persistChunks(
                          jobId,
                          lease,
                          page,
                          nextChunkIndex,
                          rows,
                          totalPages,
                        ),
                      reportProgress:
                        typeof client.reportProgress === 'function'
                          ? (progress) =>
                              client.reportProgress(jobId, lease, progress)
                          : undefined,
                      identifyTopics: async () => {
                        const topicRes = await client.identifyTopics(
                          jobId,
                          lease,
                          workDeadline,
                        );
                        topicTokens = {
                          inputTokens: topicRes.inputTokens,
                          outputTokens: topicRes.outputTokens,
                          estimatedUsd: topicRes.estimatedUsd ?? 0,
                          modelId: topicRes.modelId,
                        };
                        return topicRes.topicIds;
                      },
                      shouldStop: () =>
                        context.getRemainingTimeInMillis() <
                        config.AI_LAMBDA_TIME_BUFFER_MS,
                    },
                  });
                  return ingestionOutcome.status === 'completed'
                    ? ingestionOutcome.result
                    : { checkpointed: true };
                },
                Number(job.input_tokens ?? 0) + Number(job.output_tokens ?? 0),
                Number(job.estimated_usd ?? 0),
              ),
            );

            const totalUsage = {
              inputTokens: usageOutcome.inputTokens + topicTokens.inputTokens,
              outputTokens:
                usageOutcome.outputTokens + topicTokens.outputTokens,
              modelId: usageOutcome.modelId ?? topicTokens.modelId,
              models: usageOutcome.models,
              estimatedUsd:
                (usageOutcome.estimatedUsd ?? 0) + topicTokens.estimatedUsd ||
                null,
            };

            if (
              ingestionOutcome?.status === 'checkpointed' ||
              usageOutcome.error instanceof DeadlineReached ||
              (usageOutcome.error && Date.now() >= workDeadline)
            ) {
              await client.release(jobId, lease);
              continue;
            }
            if (usageOutcome.error) {
              const errorMessage =
                usageOutcome.error instanceof Error
                  ? usageOutcome.error.message.slice(0, 1000)
                  : 'ProcessingFailed';
              const permanent =
                usageOutcome.error instanceof HttpException &&
                [400, 422, 429].includes(usageOutcome.error.getStatus());
              await client.fail(
                jobId,
                lease,
                errorMessage,
                permanent,
                totalUsage,
              );
              if (!permanent) {
                batchItemFailures.push({ itemIdentifier: record.messageId });
              }
              continue;
            }

            if (ingestionOutcome?.status === 'completed') {
              await client.complete(
                jobId,
                lease,
                ingestionOutcome.result,
                totalUsage,
              );
            }
          } finally {
            clearInterval(timer);
          }
        } catch (error) {
          log.warn({
            event: 'lambda_record_failed',
            jobId,
            type: error instanceof Error ? error.name : 'unknown',
          });
          batchItemFailures.push({ itemIdentifier: record.messageId });
        }
      }

      return { batchItemFailures };
    });
  };
}

export const handler = createIngestionHandler();
