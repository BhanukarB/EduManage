import { remainingTimeout } from '../modules/common/deadline';
import { HttpException, Logger } from '@nestjs/common';
import { performance } from 'node:perf_hooks';
import { config, required } from '../modules/common/config';
import type { ClaimResult } from '../modules/common/contracts';
import type {
  IngestionChunkRow,
  IngestionMetrics,
  IngestionProgress,
} from '../modules/processing/ingestion-pipeline';
import type { UsageAccountant } from '../modules/providers/accounting';

export interface UsageSummaryPayload {
  inputTokens: number;
  outputTokens: number;
  modelId: string | null;
  models: string[];
  estimatedUsd: number | null;
}

const SAFE_HTTP_ERRORS = new Set([
  'Bad Request',
  'Unauthorized',
  'Forbidden',
  'Not Found',
  'Conflict',
  'Payload Too Large',
  'Unprocessable Entity',
  'Too Many Requests',
  'Internal Server Error',
  'Bad Gateway',
  'Service Unavailable',
  'Gateway Timeout',
]);

const SAFE_ZOD_PATH_RE =
  /^(?:lease|page|nextChunkIndex|totalPages|chunks|stage|processedPages|generatedChunks|deadlineMs|result|usage|seq|model|inputTokens|outputTokens|errorMessage|permanent)(?:\.[A-Za-z0-9_]+)*$/;

const SAFE_ZOD_ISSUE_RE =
  /^(Too big|Too small|Invalid UUID|Invalid input|Invalid option|Invalid enum value|Invalid type|Invalid string|Expected|Required)\b/i;

const SENSITIVE_TERM_RE =
  /\b(?:bearer|basic|token|secret|password|authorization|credential|api[-_]?key|key|embedding|content|prompt|document|text|eyJ[A-Za-z0-9_-]*|AKIA[0-9A-Z]{16})\b/i;

const EMBEDDING_ARRAY_RE =
  /\[(?:\s*-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\s*,){2,}\s*-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\s*\]/;

const BARE_FLOAT_LIST_RE =
  /(?:-?\d+\.\d+(?:[eE][+-]?\d+)?\s*,\s*){2,}-?\d+\.\d+(?:[eE][+-]?\d+)?/;

function redactSensitiveFragments(value: string, secret?: string): string {
  const result = secret ? value.split(secret).join('[redacted]') : value;
  return result
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '[redacted]')
    .replace(
      /\b(x-internal-token|token|secret|password|authorization|api[-_]?key|key)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[redacted]',
    )
    .replace(
      /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
      '[redacted]',
    )
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\b[A-Fa-f0-9]{24,}\b/g, '[redacted]')
    .replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, '[redacted]')
    .replace(EMBEDDING_ARRAY_RE, '[redacted]')
    .replace(BARE_FLOAT_LIST_RE, '[redacted]')
    .replace(/\{[^}]*\}/g, '[redacted]')
    .replace(/"(?:[^"\\]|\\.)*"/g, (quoted) => {
      const inner = quoted.slice(1, -1);
      return inner.length > 24 || /\s/.test(inner) ? '"[redacted]"' : quoted;
    })
    .replace(/'(?:[^'\\]|\\.)*'/g, (quoted) => {
      const inner = quoted.slice(1, -1);
      return inner.length > 24 || /\s/.test(inner) ? "'[redacted]'" : quoted;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeCallbackMessageItem(item: string, secret?: string): string {
  const collapsed = item.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const spaceIdx = collapsed.indexOf(' ');
  if (spaceIdx > 0) {
    const path = collapsed.slice(0, spaceIdx);
    const rest = collapsed.slice(spaceIdx + 1);
    if (SAFE_ZOD_PATH_RE.test(path)) {
      const unknownKeysMatch = /^Unrecognized (keys?):\s*(.*)$/i.exec(rest);
      if (unknownKeysMatch) {
        const leadingKeys =
          /^("[A-Za-z_][A-Za-z0-9_]{0,40}"(?:\s*,\s*"[A-Za-z_][A-Za-z0-9_]{0,40}")*)/.exec(
            unknownKeysMatch[2],
          );
        if (leadingKeys?.[1]) {
          return `${path} Unrecognized ${unknownKeysMatch[1]}: ${leadingKeys[1]}`;
        }
        return `${path} Unrecognized ${unknownKeysMatch[1]}`;
      }
      if (SAFE_ZOD_ISSUE_RE.test(rest)) {
        const withoutReceived = rest
          .replace(/[,;\s]*\breceived\b.*$/i, '')
          .trim();
        return redactSensitiveFragments(`${path} ${withoutReceived}`, secret);
      }
      return '';
    }
  }
  if (
    SAFE_HTTP_ERRORS.has(collapsed) ||
    (/^(?:Invalid|Missing|Unknown|Unsupported|Job|Organisation|Daily)\s+[A-Za-z0-9 _.-]{1,48}$/i.test(
      collapsed,
    ) &&
      !SENSITIVE_TERM_RE.test(collapsed) &&
      !(secret && collapsed.includes(secret)) &&
      !/\d+\.\d+/.test(collapsed))
  ) {
    return collapsed;
  }
  return '';
}

function sanitizeCallbackError(
  raw: string,
  status: number,
  secret?: string,
): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return '';
  }
  if (!parsed || typeof parsed !== 'object') return '';
  const record = parsed as Record<string, unknown>;
  const safeHttpError =
    typeof record.error === 'string' && SAFE_HTTP_ERRORS.has(record.error)
      ? record.error
      : '';
  if (status >= 500) return safeHttpError;

  const msg = record.message;
  const rawItems = Array.isArray(msg)
    ? msg.filter((item): item is string => typeof item === 'string')
    : typeof msg === 'string'
      ? [msg]
      : [];
  const safeItems = rawItems
    .map((item) => sanitizeCallbackMessageItem(item, secret))
    .filter(Boolean);
  const detail = safeItems.length > 0 ? safeItems.join('; ') : safeHttpError;
  return detail.length > 240 ? detail.slice(0, 237) + '...' : detail;
}

export class InternalApiClient {
  private readonly log = new Logger('InternalApiClient');
  private readonly baseUrl: string;
  private readonly token: string;
  private callbackCount = 0;
  private callbackMs = 0;

  constructor(
    baseUrl = required(config.AI_INTERNAL_API_URL, 'AI_INTERNAL_API_URL'),
    token = required(config.AI_INTERNAL_TOKEN, 'AI_INTERNAL_TOKEN'),
  ) {
    const url = new URL(baseUrl);
    if (
      (url.protocol !== 'https:' &&
        !(process.env.NODE_ENV === 'test' && url.hostname === '127.0.0.1')) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error('HTTPS internal API URL required');
    if (Buffer.byteLength(token) < 32)
      throw new Error('Internal credential too short');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  getCallbackMetrics(): { callbackCount: number; callbackMs: number } {
    return {
      callbackCount: this.callbackCount,
      callbackMs: Math.round(this.callbackMs),
    };
  }

  private async post<T>(path: string, body?: unknown): Promise<T> {
    const start = performance.now();
    try {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      if (payload && Buffer.byteLength(payload) > 2 * 1024 * 1024)
        throw new Error('Callback payload limit exceeded');
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          'x-internal-token': this.token,
        },
        body: payload,
        signal: AbortSignal.timeout(
          remainingTimeout(path.endsWith('/topics') ? 900000 : 30000),
        ),
      });
      const reader = res.body?.getReader();
      if (!reader) throw new Error('Missing callback response');
      let size = 0;
      const chunks: Buffer[] = [];
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          if (size > 128 * 1024) {
            await reader.cancel();
            throw new Error('Callback response limit exceeded');
          }
          chunks.push(Buffer.from(part.value));
        }
      } finally {
        reader.releaseLock();
      }
      if (!res.ok) {
        const detail = sanitizeCallbackError(
          Buffer.concat(chunks).toString('utf8'),
          res.status,
          this.token,
        );
        this.log.error({
          event: 'internal_callback_failed',
          path,
          status: res.status,
          ...(detail ? { detail } : {}),
        });
        throw new HttpException(
          detail
            ? `Internal callback failed (${res.status}): ${detail}`
            : `Internal callback failed (${res.status})`,
          res.status,
        );
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
    } finally {
      const durationMs = performance.now() - start;
      this.callbackCount += 1;
      this.callbackMs += durationMs;
      if (durationMs > 1000) {
        this.log.log({
          event: 'internal_callback_slow',
          path,
          durationMs: Math.round(durationMs),
        });
      }
    }
  }

  claim(jobId: string): Promise<ClaimResult> {
    return this.post<ClaimResult>(`/internal/jobs/${jobId}/claim`);
  }

  async heartbeat(jobId: string, lease: string): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/heartbeat`, { lease });
  }

  async meter(
    jobId: string,
    lease: string,
    seq: number,
    model: string,
    inputTokens: number,
    outputTokens: number,
    settle: boolean,
  ): Promise<void> {
    await this.post(
      `/internal/jobs/${jobId}/usage/${settle ? 'settle' : 'reserve'}`,
      { lease, seq, model, inputTokens, outputTokens },
    );
  }
  async persistChunks(
    jobId: string,
    lease: string,
    page: number,
    nextChunkIndex: number,
    rows: IngestionChunkRow[],
    totalPages?: number,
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
      ...(totalPages !== undefined ? { totalPages } : {}),
      chunks,
    });
  }

  async reportProgress(
    jobId: string,
    lease: string,
    progress: IngestionProgress,
  ): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/progress`, {
      lease,
      ...progress,
    });
  }

  identifyTopics(
    jobId: string,
    lease: string,
    deadlineMs: number,
  ): Promise<{
    topicIds: string[];
    inputTokens: number;
    outputTokens: number;
    modelId: string | null;
    estimatedUsd: number | null;
  }> {
    return this.post(`/internal/jobs/${jobId}/topics`, { lease, deadlineMs });
  }

  async release(jobId: string, lease: string): Promise<void> {
    await this.post(`/internal/jobs/${jobId}/release`, { lease });
  }

  async complete(
    jobId: string,
    lease: string,
    result: {
      pageCount: number;
      chunkCount: number;
      topicIds: string[];
      metrics?: IngestionMetrics;
    },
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
  let sequence = 0;
  let reserveChain: Promise<void> = Promise.resolve();
  return {
    async reserve(input: number, output: number, model?: string) {
      if (!model) throw new Error('Missing model identity');
      const ticket = reserveChain.then(async () => {
        const seq = ++sequence;
        await client.meter(jobId, lease, seq, model, input, output, false);
        return seq;
      });
      reserveChain = ticket.then(
        () => undefined,
        () => undefined,
      );
      const seq = await ticket;
      return (actualInput, actualOutput) =>
        client.meter(jobId, lease, seq, model, actualInput, actualOutput, true);
    },
  };
}
