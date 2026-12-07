import { performance } from 'node:perf_hooks';
import {
  runDocumentIngestion,
  type IngestionChunkRow,
  type IngestionProgress,
} from '../src/modules/processing/ingestion-pipeline';
import * as extractor from '../src/modules/processing/document-extractor';
import type { Document, Job } from '../src/modules/common/contracts';
import type { Models } from '../src/modules/providers/models';

describe('Optimised ingestion pipeline', () => {
  const baseDoc: Document = {
    id: '22222222-2222-4222-8222-222222222222',
    s3_key: 'documents/test.pdf',
    mime_type: 'application/pdf',
    file_name: 'test.pdf',
    processing_status: 1,
    page_count: null,
    metadata: {},
  } as Document;

  const baseJob: Job = {
    id: '99999999-9999-4999-8999-999999999999',
    organisation_id: '11111111-1111-4111-8111-111111111111',
    document_id: baseDoc.id,
    job_type: 'document-ingestion',
    status: 1,
    configuration: {},
  } as Job;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('processes pages concurrently within limit, preserves deterministic chunk order & contiguous checkpoints, and reports progress', async () => {
    let activeTranscriptions = 0;
    let maxTranscriptions = 0;

    jest.spyOn(extractor, 'createExtractionPlan').mockResolvedValue({
      totalPages: 5,
      getPage: async (pageNumber) => ({
        pageNumber,
        nativeText: `Page ${pageNumber} native text.`,
        defaultChunkType: 'text',
        needsVisualTranscription: true,
        renderPng: async () => Buffer.from(`png-${pageNumber}`),
      }),
    });

    const models = {
      structured: jest.fn(async (_task, prompt: { images?: Uint8Array[] }) => {
        activeTranscriptions++;
        maxTranscriptions = Math.max(maxTranscriptions, activeTranscriptions);
        const label = prompt.images?.[0]
          ? Buffer.from(prompt.images[0]).toString('utf8')
          : '';
        // Make earlier pages slower than later pages to test deterministic ordering
        const pageNum = Number(label.replace('png-', '')) || 1;
        await new Promise((r) => setTimeout(r, (6 - pageNum) * 8));
        activeTranscriptions--;
        return {
          value: { description: `Visual ${pageNum}`, kind: 'image' },
          model: 'test/vision',
          inputTokens: 10,
          outputTokens: 5,
        };
      }),
      embed: jest.fn(),
      embedBatch: jest.fn(async (_task, texts: string[]) =>
        texts.map((_, i) => ({
          vector: Array(512).fill(i * 0.01),
          provider: 'deepinfra',
          model: 'BAAI/bge-large-en-v1.5',
          spaceId: 'shared-512',
          dimensions: 512,
        })),
      ),
    } as unknown as Models;

    const checkpoints: Array<{
      page: number;
      nextChunkIndex: number;
      rows: IngestionChunkRow[];
      totalPages?: number;
    }> = [];
    const progressEvents: IngestionProgress[] = [];

    const outcome = await runDocumentIngestion({
      job: baseJob,
      doc: baseDoc,
      storage: {
        downloadToFile: jest.fn().mockResolvedValue(undefined),
        putImmutable: jest.fn().mockResolvedValue(undefined),
      },
      models,
      sink: {
        savePageChunksAndCheckpoint: async (
          page,
          nextChunkIndex,
          rows,
          totalPages,
        ) => {
          checkpoints.push({ page, nextChunkIndex, rows, totalPages });
        },
        reportProgress: (p) => {
          progressEvents.push(p);
        },
        identifyTopics: async () => ['33333333-3333-4333-8333-333333333333'],
      },
    });

    expect(maxTranscriptions).toBeGreaterThan(1);
    expect(maxTranscriptions).toBeLessThanOrEqual(3);
    expect(models.embedBatch).toHaveBeenCalledTimes(1);
    expect(checkpoints.map((c) => c.page)).toEqual([1, 2, 3, 4, 5]);
    expect(checkpoints.map((c) => c.nextChunkIndex)).toEqual([1, 2, 3, 4, 5]);
    expect(checkpoints.map((c) => c.rows[0].content)).toEqual([
      'Page 1 native text.\nVisual 1',
      'Page 2 native text.\nVisual 2',
      'Page 3 native text.\nVisual 3',
      'Page 4 native text.\nVisual 4',
      'Page 5 native text.\nVisual 5',
    ]);
    expect(progressEvents.some((p) => p.stage === 'downloading')).toBe(true);
    expect(progressEvents.some((p) => p.stage === 'extracting')).toBe(true);
    expect(progressEvents.some((p) => p.stage === 'transcribing')).toBe(true);
    expect(progressEvents.some((p) => p.stage === 'embedding')).toBe(true);
    expect(progressEvents.some((p) => p.stage === 'topics')).toBe(true);

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.result.metrics).toBeDefined();
      expect(outcome.result.metrics!.totalMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('benchmarks 12-page 123-chunk workload vs sequential baseline', async () => {
    const pages = 12;
    const chunksPerPage = [11, 10, 10, 10, 10, 10, 10, 10, 10, 10, 11, 11]; // sum = 123
    const llmLatencyMs = 40;
    const embedLatencyMs = 20;

    jest.spyOn(extractor, 'createExtractionPlan').mockResolvedValue({
      totalPages: pages,
      getPage: async (pageNumber) => ({
        pageNumber,
        nativeText: Array.from(
          { length: chunksPerPage[pageNumber - 1] },
          (_, c) => `P${pageNumber}C${c} ` + 'word '.repeat(260),
        ).join(' '),
        defaultChunkType: 'text',
        needsVisualTranscription: true,
        renderPng: async () => Buffer.from(`png-${pageNumber}`),
      }),
    });

    let embedRequests = 0;
    let llmRequests = 0;
    const models = {
      structured: jest.fn(async () => {
        llmRequests++;
        await new Promise((r) => setTimeout(r, llmLatencyMs));
        return {
          value: { description: 'Diagram', kind: 'image' },
          model: 'test/vision',
          inputTokens: 100,
          outputTokens: 20,
        };
      }),
      embed: jest.fn(),
      embedBatch: jest.fn(async (_task, texts: string[]) => {
        // Simulate 32-item batching like ModelRouter.embedBatch
        const batches = Math.ceil(texts.length / 32);
        embedRequests += batches;
        for (let i = 0; i < batches; i++) {
          await new Promise((r) => setTimeout(r, embedLatencyMs));
        }
        return texts.map(() => ({
          vector: Array(512).fill(0.01),
          provider: 'deepinfra',
          model: 'BAAI/bge-large-en-v1.5',
          spaceId: 'shared-512',
          dimensions: 512,
        }));
      }),
    } as unknown as Models;

    const t0 = performance.now();
    const outcome = await runDocumentIngestion({
      job: baseJob,
      doc: baseDoc,
      storage: {
        downloadToFile: jest.fn().mockResolvedValue(undefined),
        putImmutable: jest.fn().mockResolvedValue(undefined),
      },
      models,
      sink: {
        savePageChunksAndCheckpoint: jest.fn().mockResolvedValue(undefined),
        identifyTopics: jest.fn().mockResolvedValue([]),
      },
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const sequentialBaselineMs = pages * llmLatencyMs + 123 * embedLatencyMs;

    expect(outcome.status).toBe('completed');
    expect(llmRequests).toBe(12);
    expect(embedRequests).toBeLessThanOrEqual(6);
    expect(elapsedMs).toBeLessThan(sequentialBaselineMs / 4);
    console.info(
      `[Benchmark] 12 pages / 123 chunks: optimised=${elapsedMs}ms (${embedRequests} embed requests) vs sequential_baseline=${sequentialBaselineMs}ms (123 embed requests), speedup=${(sequentialBaselineMs / elapsedMs).toFixed(2)}x`,
    );
  });
});
