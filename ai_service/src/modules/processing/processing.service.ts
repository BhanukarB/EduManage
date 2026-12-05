import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Database } from '../common/database';
import { Storage } from '../documents/storage';
import { Models } from '../providers/models';
import { TopicsService } from '../topics/topics.service';
import { config } from '../common/config';
import type { Document, Job } from '../common/contracts';
import { z } from 'zod';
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
@Injectable()
export class ProcessingService {
  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
    private readonly models: Models,
    private readonly topics: TopicsService,
  ) {}
  async process(job: Job, lease: string): Promise<Record<string, unknown>> {
    const id = job.document_id;
    if (!id) throw new Error('Missing document');
    const doc = await this.db.write((trx) =>
      trx<Document>('ai.documents').where({ id }).first(),
    );
    if (!doc) throw new Error('Missing document');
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
      let index = 0;
      const sample: string[] = [];
      for (let page = 1; page <= pages; page++) {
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
          const prefix = join(dir, 'page');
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
          const png = await readFile(prefix + '.png');
          const visual = await this.models.structured(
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
        }
        if (sample.join('').length < 4000) sample.push(content.slice(0, 400));
        for (const text of splitPage(
          content,
          config.AI_CHUNK_SIZE,
          config.AI_CHUNK_OVERLAP,
        )) {
          const vector = JSON.stringify(await this.models.embed(text));
          await this.db.write(async (trx) => {
            const active = await trx<Job>('ai.generation_jobs')
              .where({ id: job.id, status: 1 })
              .whereRaw("configuration->>'lease'=?", [lease])
              .forUpdate()
              .first('id');
            if (!active) throw new Error('Lease lost');
            const values = {
              content: text,
              chunk_type: type,
              page_number: page,
              metadata: imageKey ? { imageKey } : {},
              embedding: vector,
            };
            await trx('ai.document_chunks')
              .insert({
                id: randomUUID(),
                document_id: id,
                chunk_index: index,
                ...values,
              })
              .onConflict(['document_id', 'chunk_index'])
              .merge(values);
          });
          index++;
        }
      }
      if (!index) throw new Error('Document contains no readable content');
      const topicIds = await this.topics.identify(
        job.organisation_id,
        sample.join('\n'),
      );
      return { pageCount: pages, chunkCount: index, topicIds };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
