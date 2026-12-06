import { HttpException } from '@nestjs/common';
import { config, required } from '../modules/common/config';
import type { ClaimResult } from '../modules/common/contracts';
import type { IngestionChunkRow } from '../modules/processing/ingestion-pipeline';
import type { UsageAccountant } from '../modules/providers/accounting';

export interface UsageSummaryPayload {
  inputTokens: number;
  outputTokens: number;
  modelId: string | null;
  models: string[];
  estimatedUsd: number | null;
}

export class InternalApiClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(
    baseUrl = required(config.AI_INTERNAL_API_URL, 'AI_INTERNAL_API_URL'),
    token = required(config.AI_INTERNAL_TOKEN, 'AI_INTERNAL_TOKEN'),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async post<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-token': this.token,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      let message = `Internal API error (${res.status})`;
      try {
        const data = (await res.json()) as { message?: string | string[] };
        if (Array.isArray(data.message)) message = data.message.join('; ');
        else if (typeof data.message === 'string') message = data.message;
      } catch {
        // Ignore non-JSON error bodies
      }
      throw new HttpException(message, res.status);
    }
    return (await res.json()) as T;
  }

  claim(jobId: string): Promise<ClaimResult> {
    return this.post<ClaimResult>(`/internal/jobs/${jobId}/claim`);
  }

  async heartbeat(jobId: string, lease: string): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/heartbeat`, { lease });
  }

  async reserveUsage(
    jobId: string,
    lease: string,
    inputTokens: number,
    outputTokens: number,
  ): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/usage/reserve`, {
      lease,
      inputTokens,
      outputTokens,
    });
  }

  async settleUsage(
    jobId: string,
    lease: string,
    reservedInput: number,
    reservedOutput: number,
    actualInput: number,
    actualOutput: number,
  ): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/usage/settle`, {
      lease,
      reservedInput,
      reservedOutput,
      actualInput,
      actualOutput,
    });
  }

  async persistChunks(
    jobId: string,
    lease: string,
    page: number,
    nextChunkIndex: number,
    rows: IngestionChunkRow[],
  ): Promise<void> {
    const chunks = rows.map((r) => ({
      id: r.id,
      chunk_index: r.chunk_index,
      content: r.content,
      chunk_type: r.chunk_type,
      page_number: r.page_number,
      metadata: r.metadata,
      embedding: JSON.parse(String(r.embedding)) as number[],
      embedding_provider: String(r.embedding_provider),
      embedding_model: String(r.embedding_model),
      embedding_space_id: String(r.embedding_space_id),
      embedding_dimensions: Number(r.embedding_dimensions),
    }));
    await this.post(`/internal/jobs/${jobId}/chunks`, {
      lease,
      page,
      nextChunkIndex,
      chunks,
    });
  }

  identifyTopics(
    jobId: string,
    lease: string,
    sampleText: string,
  ): Promise<{
    topicIds: string[];
    inputTokens: number;
    outputTokens: number;
    modelId: string | null;
    estimatedUsd: number | null;
  }> {
    return this.post(`/internal/jobs/${jobId}/topics`, { lease, sampleText });
  }

  async release(jobId: string, lease: string): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/release`, { lease });
  }

  async complete(
    jobId: string,
    lease: string,
    result: { pageCount: number; chunkCount: number; topicIds: string[] },
    usage: UsageSummaryPayload,
  ): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/complete`, {
      lease,
      result,
      usage,
    });
  }

  async fail(
    jobId: string,
    lease: string,
    errorMessage: string,
    permanent: boolean,
    usage: UsageSummaryPayload,
  ): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/fail`, {
      lease,
      errorMessage,
      permanent,
      usage,
    });
  }
}

export function createHttpUsageAccountant(
  client: InternalApiClient,
  jobId: string,
  lease: string,
): UsageAccountant {
  return {
    async reserve(input: number, output: number) {
      await client.reserveUsage(jobId, lease, input, output);
      return async (actualInput: number, actualOutput: number) => {
        await client.settleUsage(
          jobId,
          lease,
          input,
          output,
          actualInput,
          actualOutput,
        );
      };
    },
  };
}
