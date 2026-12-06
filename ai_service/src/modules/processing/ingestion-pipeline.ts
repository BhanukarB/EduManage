import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { config } from '../common/config';
import type { Document, Job } from '../common/contracts';
import { embeddingColumns } from '../common/embedding';
import { extensionForMime, inferMimeType } from '../documents/formats';
import type { Models } from '../providers/models';
import { createExtractionPlan } from './document-extractor';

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
  ): Promise<void>;
  identifyTopics(sampleText: string): Promise<string[]>;
  shouldStop?: () => boolean;
}

export type IngestionOutcome =
  | {
      status: 'completed';
      result: { pageCount: number; chunkCount: number; topicIds: string[] };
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

  const mimeType = inferMimeType(doc.file_name ?? doc.s3_key, doc.mime_type);
  const ext = extensionForMime(mimeType);
  const dir = await mkdtemp(join(tmpdir(), 'edbook-'));

  try {
    const file = join(dir, `source${ext}`);
    await storage.downloadToFile(doc.s3_key, file);
    const plan = await createExtractionPlan(file, mimeType, dir);
    const pages = plan.totalPages;
    if (!pages || pages > config.AI_MAX_PAGES) {
      throw new Error('Document page limit exceeded');
    }

    const pageSnippets: string[] = [];

    for (let page = startPage; page <= pages; page++) {
      if (sink.shouldStop?.()) {
        return {
          status: 'checkpointed',
          lastProcessedPage,
          nextChunkIndex: index,
        };
      }

      const extracted = await plan.getPage(page);
      let content = extracted.nativeText;
      let imageKey: string | undefined;
      let type: 'text' | 'image' | 'table' | 'mixed' =
        extracted.defaultChunkType;

      if (extracted.needsVisualTranscription && extracted.renderPng) {
        const pngPath = join(dir, `page-${page}.png`);
        try {
          const png = await extracted.renderPng();
          const visual = await models.structured(
            'transcription',
            {
              instruction:
                'Read this educational page. Return JSON {"description":string,"kind":"image"|"table"|"mixed"}. Transcribe scanned text, describe diagrams, table values and equations accurately.',
              data: 'Describe the page.',
              images: [png],
            },
            z.strictObject({
              description: z.string().max(24000),
              kind: z.enum(['image', 'table', 'mixed']),
            }),
          );
          content = [extracted.nativeText, visual.value.description]
            .filter(Boolean)
            .join('\n');
          type = visual.value.kind;
          imageKey =
            'images/' +
            doc.id +
            '/' +
            createHash('sha256').update(png).digest('hex') +
            '.png';
          await storage.putImmutable(imageKey, png, 'image/png');
        } finally {
          await unlink(pngPath).catch(() => undefined);
        }
      }

      if (content) pageSnippets.push(content);

      const pageChunks = splitPage(
        content,
        config.AI_CHUNK_SIZE,
        config.AI_CHUNK_OVERLAP,
      );
      const rows: IngestionChunkRow[] = [];
      for (const text of pageChunks) {
        const vector = await models.embed('embedding', text);
        const cols = embeddingColumns(vector);
        rows.push({
          id: randomUUID(),
          document_id: doc.id,
          chunk_index: index++,
          content: text,
          chunk_type: type,
          page_number: page,
          metadata: imageKey ? { imageKey } : {},
          embedding: cols.embedding,
          embedding_provider: cols.embedding_provider,
          embedding_model: cols.embedding_model,
          embedding_space_id: cols.embedding_space_id,
          embedding_dimensions: cols.embedding_dimensions,
        });
      }
      if (rows.length > 0 || page === pages) {
        await sink.savePageChunksAndCheckpoint(page, index, rows);
      }
      lastProcessedPage = page;
    }

    if (!index) throw new Error('Document contains no readable content');
    const sampleText = sampleRepresentativeText(
      pageSnippets,
      config.AI_TOPIC_SAMPLE_CHARS,
    );
    const topicIds = await sink.identifyTopics(sampleText);
    return {
      status: 'completed',
      result: { pageCount: pages, chunkCount: index, topicIds },
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
