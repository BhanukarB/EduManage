import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Storage } from '../documents/storage';
import { Models } from '../providers/models';
import { embeddingColumns } from '../common/embedding';
import { TopicsService } from '../topics/topics.service';
import { config } from '../common/config';
import type { Job } from '../common/contracts';
import { ProcessingRepository } from './processing.repository';

const command = promisify(execFile);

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

@Injectable()
export class ProcessingService {
  constructor(
    private readonly repo: ProcessingRepository,
    private readonly storage: Storage,
    private readonly models: Models,
    private readonly topics: TopicsService,
  ) {}

  async process(job: Job, lease: string): Promise<Record<string, unknown>> {
    const id = job.document_id;
    if (!id) throw new Error('Missing document');
    const doc = await this.repo.findDocumentById(id);
    if (!doc) throw new Error('Missing document');

    const startPage =
      Math.max(0, Number(job.configuration.lastProcessedPage ?? 0)) + 1;
    let index = Math.max(0, Number(job.configuration.nextChunkIndex ?? 0));

    const dir = await mkdtemp(join(tmpdir(), 'edbook-'));
    try {
      const file = join(dir, 'source.pdf');
      await writeFile(file, await this.storage.bytes(doc.s3_key));
      const opts = {
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
        env: { PATH: process.env.PATH, LC_ALL: 'C' },
      };
      const info = await command('pdfinfo', [file], opts);
      const pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1]);
      if (!pages || pages > config.AI_MAX_PAGES)
        throw new Error('PDF page limit exceeded');

      const pageSnippets: string[] = [];

      for (let page = startPage; page <= pages; page++) {
        const range = ['-f', String(page), '-l', String(page)];
        const native = (
          await command('pdftotext', [...range, '-layout', file, '-'], opts)
        ).stdout.trim();
        const images = (
          await command('pdfimages', [...range, '-list', file], opts)
        ).stdout;
        let content = native;
        let imageKey: string | undefined;
        let type = 'text';

        if (
          native.length < 48 ||
          /^\s*\d+\s+\d+\s+image\s+/m.test(images) ||
          /\b(diagram|figure|graph)\b/i.test(native)
        ) {
          const prefix = join(dir, `page-${page}`);
          const pngPath = prefix + '.png';
          try {
            await command(
              'pdftoppm',
              [
                ...range,
                '-singlefile',
                '-scale-to',
                '1200',
                '-png',
                file,
                prefix,
              ],
              opts,
            );
            const png = await readFile(pngPath);
            const visual = await this.models.structured(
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
            content = [native, visual.value.description]
              .filter(Boolean)
              .join('\n');
            type = visual.value.kind;
            imageKey =
              'images/' +
              id +
              '/' +
              createHash('sha256').update(png).digest('hex') +
              '.png';
            await this.storage.putImmutable(imageKey, png, 'image/png');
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
        if (pageChunks.length > 0) {
          const rows: Array<Record<string, unknown>> = [];
          for (const text of pageChunks) {
            const vector = await this.models.embed('embedding', text);
            rows.push({
              id: randomUUID(),
              document_id: id,
              chunk_index: index++,
              content: text,
              chunk_type: type,
              page_number: page,
              metadata: imageKey ? { imageKey } : {},
              ...embeddingColumns(vector),
            });
          }
          await this.repo.savePageChunksAndCheckpoint(
            job,
            lease,
            rows,
            page,
            index,
          );
        }
      }

      if (!index) throw new Error('Document contains no readable content');
      const sampleText = sampleRepresentativeText(
        pageSnippets,
        config.AI_TOPIC_SAMPLE_CHARS,
      );
      const topicIds = sampleText
        ? await this.topics.identify(job.organisation_id, sampleText)
        : [];
      return { pageCount: pages, chunkCount: index, topicIds };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
