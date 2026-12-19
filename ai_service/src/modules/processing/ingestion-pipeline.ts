import { Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { mapWithConcurrency } from '../common/concurrency';
import { config } from '../common/config';
import type { Document, Job } from '../common/contracts';
import { embeddingColumns } from '../common/embedding';
import { extensionForMime, inferMimeType } from '../documents/formats';
import type { Models } from '../providers/models';
import { getUsageSnapshot } from '../providers/usage';
import { createExtractionPlan } from './document-extractor';

const log = new Logger('IngestionPipeline');

export type IngestionStage =
  | 'queued'
  | 'downloading'
  | 'extracting'
  | 'transcribing'
  | 'embedding'
  | 'persisting'
  | 'topics'
  | 'completed'
  | 'failed';

export interface IngestionProgress {
  stage: IngestionStage;
  totalPages: number | null;
  processedPages: number;
  generatedChunks: number;
}

export interface IngestionMetrics {
  totalMs: number;
  downloadMs: number;
  extractionMs: number;
  visualTranscriptionMs: number;
  embeddingMs: number;
  persistenceMs: number;
  topicIdentificationMs: number;
  providerRequests: number;
  embeddingRequests: number;
  inferenceRequests: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

export interface StructuralContext {
  chapter?: string;
  section?: string;
  heading?: string;
}

const CHAPTER_HEADING_RE =
  /^(?:chapter|unit|lesson|module)\s+(?:\d+|[IVXLCDM]+)\b[:.\-\s]*([^\n]{0,100})/i;
const SECTION_HEADING_RE =
  /^(?:section\s+)?(\d+(?:\.\d+){1,3})\s+([^\n]{2,100})/i;
const MARKDOWN_HEADING_RE = /^(#{1,3})\s+([^\n]{2,100})$/;

/**
 * Extracts lightweight chapter, section, and heading hints from a page's text
 * without any extra LLM calls. For curated documents without formal chapter
 * structure, only genuine short headings are recorded (never fabricated).
 */
export function extractStructuralContext(
  text: string,
  previous: StructuralContext = {},
): StructuralContext {
  let chapter = previous.chapter;
  let section = previous.section;
  let heading: string | undefined;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2 && l.length <= 120);

  for (const line of lines.slice(0, 25)) {
    const chMatch = CHAPTER_HEADING_RE.exec(line);
    if (chMatch) {
      chapter = line.slice(0, 100);
      heading = chapter;
      section = undefined;
      continue;
    }
    const mdMatch = MARKDOWN_HEADING_RE.exec(line);
    if (mdMatch) {
      const title = mdMatch[2].trim().slice(0, 100);
      if (mdMatch[1].length === 1) {
        chapter = title;
      } else {
        section = title;
      }
      if (!heading) heading = title;
      continue;
    }
    const secMatch = SECTION_HEADING_RE.exec(line);
    if (secMatch && !/[.;,]$/.test(line)) {
      section = line.slice(0, 100);
      if (!heading) heading = section;
      continue;
    }
    // Curated notes fallback: concise standalone title line near top of page
    if (
      !heading &&
      lines.indexOf(line) <= 2 &&
      line.length >= 4 &&
      line.length <= 72 &&
      /^[A-Z0-9]/.test(line) &&
      !/[.?!,;]$/.test(line) &&
      line.split(/\s+/).length <= 9
    ) {
      heading = line;
    }
  }

  return {
    ...(chapter ? { chapter } : {}),
    ...(section ? { section } : {}),
    ...(heading ? { heading } : {}),
  };
}

export function splitPage(
  text: string,
  size: number,
  overlap: number,
): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end);
      if (space > start + overlap + size / 4) end = space;
    }
    const part = text.slice(start, end).trim();
    if (part) chunks.push(part);
    if (end === text.length) break;
    start = end - overlap;
  }
  return chunks;
}

export function sampleRepresentativeText(
  pageSnippets: string[],
  maxChars: number,
): string {
  if (pageSnippets.length === 0) return '';
  const totalPages = pageSnippets.length;
  const maxSnippets = Math.min(totalPages, 10);
  const perSnippet = Math.max(120, Math.floor(maxChars / maxSnippets));
  const selected: string[] = [];
  const step =
    totalPages <= maxSnippets ? 1 : (totalPages - 1) / (maxSnippets - 1);
  for (let i = 0; i < maxSnippets; i++) {
    const idx = Math.min(totalPages - 1, Math.round(i * step));
    const snippet = pageSnippets[idx]?.slice(0, perSnippet).trim();
    if (snippet) selected.push(snippet);
  }
  return selected.join('\n').slice(0, maxChars);
}

export interface IngestionStorage {
  downloadToFile(key: string, destPath: string): Promise<unknown>;
  putImmutable(key: string, data: Buffer, contentType: string): Promise<void>;
}

export interface IngestionChunkRow {
  id: string;
  document_id: string;
  chunk_index: number;
  content: string;
  chunk_type: 'text' | 'image' | 'table' | 'mixed';
  page_number: number;
  metadata: Record<string, unknown>;
  embedding: string | number | null;
  embedding_provider: string | number | null;
  embedding_model: string | number | null;
  embedding_space_id: string | number | null;
  embedding_dimensions: string | number | null;
}

export interface IngestionSink {
  savePageChunksAndCheckpoint(
    page: number,
    nextChunkIndex: number,
    rows: IngestionChunkRow[],
    totalPages?: number,
  ): Promise<void>;
  identifyTopics(sampleText: string): Promise<string[]>;
  reportProgress?: (progress: IngestionProgress) => Promise<void> | void;
  shouldStop?: () => boolean;
}

export type IngestionOutcome =
  | {
      status: 'completed';
      result: {
        pageCount: number;
        chunkCount: number;
        topicIds: string[];
        metrics?: IngestionMetrics;
      };
    }
  | {
      status: 'checkpointed';
      lastProcessedPage: number;
      nextChunkIndex: number;
    };

export async function runDocumentIngestion(params: {
  job: Job;
  doc: Document;
  storage: IngestionStorage;
  models: Models;
  sink: IngestionSink;
}): Promise<IngestionOutcome> {
  const { job, doc, storage, models, sink } = params;
  const startPage =
    Math.max(0, Number(job.configuration.lastProcessedPage ?? 0)) + 1;
  let index = Math.max(0, Number(job.configuration.nextChunkIndex ?? 0));
  let lastProcessedPage = startPage - 1;

  const totalStart = performance.now();
  let downloadMs = 0;
  let extractionMs = 0;
  let visualTranscriptionMs = 0;
  let embeddingMs = 0;
  let persistenceMs = 0;
  let topicIdentificationMs = 0;
  let lastProgressAt = 0;
  let lastProgressStage: IngestionStage | undefined;

  const emitProgress = async (
    progress: IngestionProgress,
    force = false,
  ): Promise<void> => {
    if (!sink.reportProgress) return;
    const now = performance.now();
    if (
      !force &&
      lastProgressStage === progress.stage &&
      now - lastProgressAt < config.AI_PROGRESS_INTERVAL_MS
    ) {
      return;
    }
    lastProgressAt = now;
    lastProgressStage = progress.stage;
    await Promise.resolve(sink.reportProgress(progress)).catch(() => undefined);
  };

  const mimeType = inferMimeType(doc.file_name ?? doc.s3_key, doc.mime_type);
  const ext = extensionForMime(mimeType);
  const dir = await mkdtemp(join(tmpdir(), 'edbook-'));

  try {
    await emitProgress(
      {
        stage: 'downloading',
        totalPages: null,
        processedPages: lastProcessedPage,
        generatedChunks: index,
      },
      true,
    );
    const file = join(dir, `source${ext}`);
    const downloadStart = performance.now();
    await storage.downloadToFile(doc.s3_key, file);
    downloadMs = performance.now() - downloadStart;

    const planStart = performance.now();
    const plan = await createExtractionPlan(file, mimeType, dir);
    extractionMs += performance.now() - planStart;

    const pages = plan.totalPages;
    if (!pages || pages > config.AI_MAX_PAGES) {
      throw new Error('Document page limit exceeded');
    }

    const pageSnippets: string[] = [];
    let currentStructure: StructuralContext = {};
    const pageConcurrency = Math.max(1, config.AI_PAGE_CONCURRENCY);
    const windowSize = Math.max(
      pageConcurrency,
      Math.min(config.AI_EMBED_BATCH_SIZE, pageConcurrency * 2),
    );

    for (
      let windowStart = startPage;
      windowStart <= pages;
      windowStart += windowSize
    ) {
      if (sink.shouldStop?.()) {
        return {
          status: 'checkpointed',
          lastProcessedPage,
          nextChunkIndex: index,
        };
      }

      const windowEnd = Math.min(pages, windowStart + windowSize - 1);
      const windowPages = Array.from(
        { length: windowEnd - windowStart + 1 },
        (_, offset) => windowStart + offset,
      );

      await emitProgress({
        stage: 'extracting',
        totalPages: pages,
        processedPages: lastProcessedPage,
        generatedChunks: index,
      });

      let reportedTranscribing = false;
      const preparedPages = await mapWithConcurrency(
        windowPages,
        pageConcurrency,
        async (page) => {
          const extractStart = performance.now();
          const extracted = await plan.getPage(page);
          extractionMs += performance.now() - extractStart;

          let content = extracted.nativeText;
          let imageKey: string | undefined;
          let type: 'text' | 'image' | 'table' | 'mixed' =
            extracted.defaultChunkType;

          if (extracted.needsVisualTranscription && extracted.renderPng) {
            if (!reportedTranscribing) {
              reportedTranscribing = true;
              void emitProgress({
                stage: 'transcribing',
                totalPages: pages,
                processedPages: lastProcessedPage,
                generatedChunks: index,
              });
            }
            const transcribeStart = performance.now();
            const pngPath = join(dir, `page-${page}.png`);
            try {
              const png = await extracted.renderPng();
              imageKey =
                'images/' +
                doc.id +
                '/' +
                createHash('sha256').update(png).digest('hex') +
                '.png';
              const [visual] = await Promise.all([
                models.structured(
                  'transcription',
                  {
                    instruction:
                      'Read this educational page. Return JSON {"description":string,"kind":"image"|"table"|"mixed"}. The "kind" field must be strictly "image", "table", or "mixed" (use "image" for diagrams/figures/charts, "table" for tabular data, "mixed" for both). Transcribe scanned text, describe diagrams, table values and equations accurately.',
                    data: 'Describe the page.',
                    images: [png],
                  },
                  z.strictObject({
                    description: z.string().max(24000),
                    kind: z.enum(['image', 'table', 'mixed']),
                  }),
                ),
                storage.putImmutable(imageKey, png, 'image/png'),
              ]);
              content = [extracted.nativeText, visual.value.description]
                .filter(Boolean)
                .join('\n');
              type = visual.value.kind;
            } finally {
              await unlink(pngPath).catch(() => undefined);
              visualTranscriptionMs += performance.now() - transcribeStart;
            }
          }

          const pageChunks = splitPage(
            content,
            config.AI_CHUNK_SIZE,
            config.AI_CHUNK_OVERLAP,
          );
          return { page, content, type, imageKey, pageChunks };
        },
      );

      for (const prepared of preparedPages) {
        if (prepared.content) pageSnippets.push(prepared.content);
      }

      const allTexts = preparedPages.flatMap((p) => p.pageChunks);
      const vectors =
        allTexts.length === 0
          ? []
          : await (async () => {
              await emitProgress({
                stage: 'embedding',
                totalPages: pages,
                processedPages: lastProcessedPage,
                generatedChunks: index,
              });
              const embedStart = performance.now();
              try {
                return typeof models.embedBatch === 'function'
                  ? await models.embedBatch('embedding', allTexts)
                  : await mapWithConcurrency(
                      allTexts,
                      config.AI_EMBED_CONCURRENCY,
                      (text) => models.embed('embedding', text),
                    );
              } finally {
                embeddingMs += performance.now() - embedStart;
              }
            })();

      const persistStart = performance.now();
      let vectorOffset = 0;
      for (const prepared of preparedPages) {
        currentStructure = extractStructuralContext(
          prepared.content,
          currentStructure,
        );
        const rows: IngestionChunkRow[] = [];
        for (const text of prepared.pageChunks) {
          const vector = vectors[vectorOffset++];
          const cols = embeddingColumns(vector);
          const chunkStructure = extractStructuralContext(
            text,
            currentStructure,
          );
          const metadata: Record<string, unknown> = {
            ...(prepared.imageKey ? { imageKey: prepared.imageKey } : {}),
            ...(chunkStructure.chapter
              ? { chapter: chunkStructure.chapter }
              : {}),
            ...(chunkStructure.section
              ? { section: chunkStructure.section }
              : {}),
            ...(chunkStructure.heading
              ? { heading: chunkStructure.heading }
              : {}),
          };
          rows.push({
            id: randomUUID(),
            document_id: doc.id,
            chunk_index: index++,
            content: text,
            chunk_type: prepared.type,
            page_number: prepared.page,
            metadata,
            embedding: cols.embedding,
            embedding_provider: cols.embedding_provider,
            embedding_model: cols.embedding_model,
            embedding_space_id: cols.embedding_space_id,
            embedding_dimensions: cols.embedding_dimensions,
          });
        }
        await sink.savePageChunksAndCheckpoint(
          prepared.page,
          index,
          rows,
          pages,
        );
        lastProcessedPage = prepared.page;
        if (lastProcessedPage < pages && sink.shouldStop?.()) {
          return {
            status: 'checkpointed',
            lastProcessedPage,
            nextChunkIndex: index,
          };
        }
      }
      persistenceMs += performance.now() - persistStart;
    }

    if (!index) throw new Error('Document contains no readable content');

    await emitProgress(
      {
        stage: 'topics',
        totalPages: pages,
        processedPages: pages,
        generatedChunks: index,
      },
      true,
    );
    const sampleText = sampleRepresentativeText(
      pageSnippets,
      config.AI_TOPIC_SAMPLE_CHARS,
    );
    const topicStart = performance.now();
    const topicIds = await sink.identifyTopics(sampleText);
    topicIdentificationMs += performance.now() - topicStart;

    const usage = getUsageSnapshot();
    const metrics: IngestionMetrics = {
      totalMs: Math.round(performance.now() - totalStart),
      downloadMs: Math.round(downloadMs),
      extractionMs: Math.round(extractionMs),
      visualTranscriptionMs: Math.round(visualTranscriptionMs),
      embeddingMs: Math.round(embeddingMs),
      persistenceMs: Math.round(persistenceMs),
      topicIdentificationMs: Math.round(topicIdentificationMs),
      providerRequests: usage?.providerRequests ?? 0,
      embeddingRequests: usage?.embeddingRequests ?? 0,
      inferenceRequests: usage?.inferenceRequests ?? 0,
      inputTokens: usage?.inputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      estimatedUsd: usage?.estimatedUsd ?? 0,
    };

    log.log({
      event: 'ingestion_performance',
      documentId: doc.id,
      jobId: job.id,
      pageCount: pages,
      chunkCount: index,
      ...metrics,
    });

    return {
      status: 'completed',
      result: { pageCount: pages, chunkCount: index, topicIds, metrics },
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
