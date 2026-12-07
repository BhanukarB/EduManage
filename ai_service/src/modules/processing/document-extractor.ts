import { pathToFileURL } from 'node:url';
import { remainingTimeout } from '../common/deadline';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { config } from '../common/config';
import { isImageMime } from '../documents/formats';

const exec = promisify(execFile);
function command(
  file: string,
  args: string[],
  opts: typeof EXEC_OPTS,
): Promise<{ stdout: string; stderr: string }> {
  return exec(file, args, {
    ...opts,
    timeout: remainingTimeout(opts.timeout),
    killSignal: 'SIGKILL',
    encoding: 'utf8',
  });
}

export const EXEC_OPTS = {
  timeout: 60_000,
  maxBuffer: 4 * 1024 * 1024,
  env: { PATH: process.env.PATH, LC_ALL: 'C' },
};

export interface ExtractedPage {
  pageNumber: number;
  nativeText: string;
  defaultChunkType: 'text' | 'table' | 'image';
  needsVisualTranscription: boolean;
  renderPng?: () => Promise<Buffer>;
}

export interface ExtractionPlan {
  totalPages: number;
  getPage(pageNumber: number): Promise<ExtractedPage>;
}

function splitTextIntoPages(text: string, charsPerPage = 4500): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const pages: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + charsPerPage, normalized.length);
    if (end < normalized.length) {
      const nl = normalized.lastIndexOf('\n', end);
      if (nl > start + charsPerPage / 2) end = nl;
    }
    const slice = normalized.slice(start, end).trim();
    if (slice) pages.push(slice);
    if (end >= normalized.length) break;
    start = end;
  }
  return pages;
}

export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function formatMarkdownTable(headers: string[], rows: string[][]): string {
  const width = Math.max(headers.length, ...rows.map((r) => r.length), 1);
  const pad = (r: string[]): string[] =>
    Array.from({ length: width }, (_, i) =>
      (r[i] ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim(),
    );
  const head = pad(headers);
  const sep = Array.from({ length: width }, () => '---');
  const lines = [
    `| ${head.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...rows.map((r) => `| ${pad(r).join(' | ')} |`),
  ];
  return lines.join('\n');
}

function tableRowsToPages(
  rows: string[][],
  titlePrefix?: string,
  rowsPerPage = 50,
): string[] {
  if (rows.length === 0) return [];
  const header = rows[0];
  const body = rows.slice(1);
  if (body.length === 0) {
    const table = formatMarkdownTable(header, []);
    return [titlePrefix ? `${titlePrefix}\n\n${table}` : table];
  }
  const pages: string[] = [];
  for (let i = 0; i < body.length; i += rowsPerPage) {
    const slice = body.slice(i, i + rowsPerPage);
    const table = formatMarkdownTable(header, slice);
    pages.push(titlePrefix ? `${titlePrefix}\n\n${table}` : table);
  }
  return pages;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function extractOoxmlTextPages(
  filePath: string,
  kind: 'docx' | 'pptx',
): Promise<string[]> {
  const data = await readFile(filePath);
  const zip = await JSZip.loadAsync(data);
  if (kind === 'docx') {
    const docFile = zip.file('word/document.xml');
    if (!docFile) return [];
    const xml = await docFile.async('string');
    const paragraphs = xml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:tc>/g, ' | ')
      .replace(/<[^>]+>/g, ' ');
    return splitTextIntoPages(decodeXmlEntities(paragraphs));
  }
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(/\d+/.exec(a)?.[0] ?? 0);
      const nb = Number(/\d+/.exec(b)?.[0] ?? 0);
      return na - nb;
    });
  const slides: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async('string');
    const text = decodeXmlEntities(
      xml.replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, ' '),
    )
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (text) slides.push(text);
  }
  return slides;
}

function parsePdfImagesByPage(
  stdout: string,
  minWidth: number,
  minHeight: number,
): Map<number, boolean> {
  const result = new Map<number, boolean>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('page') || line.startsWith('---')) continue;
    const parts = line.split(/\s+/);
    const page = Number(parts[0]);
    const type = parts[2];
    const width = Number(parts[3]);
    const height = Number(parts[4]);
    if (!Number.isInteger(page) || page < 1) continue;
    if (type === 'smask') continue;
    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width >= minWidth &&
      height >= minHeight
    ) {
      result.set(page, true);
    }
  }
  return result;
}

async function createPdfPlan(
  pdfPath: string,
  tempDir: string,
): Promise<ExtractionPlan> {
  const [info, imagesInfo] = await Promise.all([
    command('pdfinfo', [pdfPath], EXEC_OPTS),
    command('pdfimages', ['-list', pdfPath], EXEC_OPTS).catch(() => ({
      stdout: '',
      stderr: '',
    })),
  ]);
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1]);
  if (!pages || pages > config.AI_MAX_PAGES) {
    throw new Error('PDF page limit exceeded');
  }
  const substantialImages = parsePdfImagesByPage(
    imagesInfo.stdout,
    config.AI_PDF_IMAGE_MIN_WIDTH,
    config.AI_PDF_IMAGE_MIN_HEIGHT,
  );
  return {
    totalPages: pages,
    async getPage(pageNumber: number): Promise<ExtractedPage> {
      const range = ['-f', String(pageNumber), '-l', String(pageNumber)];
      const native = (
        await command(
          'pdftotext',
          [...range, '-layout', pdfPath, '-'],
          EXEC_OPTS,
        )
      ).stdout.trim();
      const hasSubstantialImage = substantialImages.get(pageNumber) ?? false;
      const hasVisualKeyword = /\b(diagram|figure|graph)\b/i.test(native);
      const needsVisual =
        native.length < config.AI_PDF_MIN_NATIVE_CHARS ||
        hasSubstantialImage ||
        (hasVisualKeyword &&
          native.length < config.AI_PDF_KEYWORD_VISUAL_MAX_CHARS);

      return {
        pageNumber,
        nativeText: native,
        defaultChunkType: 'text',
        needsVisualTranscription: needsVisual,
        renderPng: needsVisual
          ? async () => {
              const prefix = join(tempDir, `page-${pageNumber}`);
              const pngPath = `${prefix}.png`;
              await command(
                'pdftoppm',
                [
                  ...range,
                  '-singlefile',
                  '-scale-to',
                  '1200',
                  '-png',
                  pdfPath,
                  prefix,
                ],
                EXEC_OPTS,
              );
              return readFile(pngPath);
            }
          : undefined,
      };
    },
  };
}

async function convertOfficeToPdf(
  filePath: string,
  tempDir: string,
): Promise<string> {
  await command(
    'soffice',
    [
      '-env:UserInstallation=' +
        pathToFileURL(join(tempDir, 'office-profile')).href,
      '--headless',
      '--norestore',
      '--convert-to',
      'pdf',
      '--outdir',
      tempDir,
      filePath,
    ],
    { ...EXEC_OPTS, timeout: 120_000 },
  );
  const base = basename(filePath).replace(/\.[^.]+$/, '');
  return join(tempDir, `${base}.pdf`);
}

async function convertImageToPng(
  filePath: string,
  mimeType: string,
  tempDir: string,
): Promise<Buffer> {
  const limits = [
    '-limit',
    'memory',
    '128MiB',
    '-limit',
    'map',
    '256MiB',
    '-limit',
    'disk',
    '128MiB',
    '-limit',
    'width',
    '8192',
    '-limit',
    'height',
    '8192',
    '-limit',
    'list-length',
    '16',
  ];
  const coder = mimeType.split('/')[1].toUpperCase();
  const image = coder + ':' + filePath;
  const dimensions = await command(
    'identify',
    [...limits, '-ping', '-format', '%w %h\n', image],
    EXEC_OPTS,
  );
  const frames = dimensions.stdout.trim().split('\n');
  let pixels = 0;
  for (const frame of frames) {
    const [w, h] = frame.split(' ').map(Number);
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      h < 1 ||
      w > 8192 ||
      h > 8192
    )
      throw new Error('Invalid image dimensions');
    pixels += w * h;
  }
  if (frames.length > 16 || pixels > 24_000_000)
    throw new Error('Image pixel limit exceeded');
  const outPath = join(tempDir, 'normalized.png');
  await command(
    'convert',
    [
      ...limits,
      image + '[0]',
      '-auto-orient',
      '-resize',
      '1200x1200>',
      'png:' + outPath,
    ],
    EXEC_OPTS,
  );
  return readFile(outPath);
}

export async function createExtractionPlan(
  filePath: string,
  mimeType: string,
  tempDir: string,
): Promise<ExtractionPlan> {
  const mime = mimeType.toLowerCase();

  if (mime.includes('openxmlformats')) {
    const file = await readFile(filePath);
    const zip = await JSZip.loadAsync(file);
    const entries = Object.values(zip.files);
    if (entries.length > 2048)
      throw new Error('Office archive entry limit exceeded');
    let expanded = 0;
    for (const entry of entries) {
      if (entry.dir) continue;
      let entryBytes = 0;
      await new Promise<void>((resolve, reject) => {
        const stream = entry.nodeStream();
        stream
          .on('data', (block: Uint8Array) => {
            try {
              remainingTimeout(60000);
              expanded += block.length;
              entryBytes += block.length;
              if (
                entryBytes > 16 * 1024 * 1024 ||
                expanded > Math.min(64 * 1024 * 1024, file.length * 200)
              )
                throw new Error('Office archive expansion limit exceeded');
            } catch (error) {
              stream.pause();
              reject(
                error instanceof Error ? error : new Error('Invalid archive'),
              );
            }
          })
          .on('error', reject)
          .on('end', resolve)
          .resume();
      });
    }
  }
  if (mime === 'application/pdf') {
    return createPdfPlan(filePath, tempDir);
  }

  if (isImageMime(mime)) {
    return {
      totalPages: 1,
      getPage(): Promise<ExtractedPage> {
        return Promise.resolve({
          pageNumber: 1,
          nativeText: '',
          defaultChunkType: 'image',
          needsVisualTranscription: true,
          renderPng: () => convertImageToPng(filePath, mime, tempDir),
        });
      },
    };
  }

  if (mime === 'text/plain') {
    const raw = await readFile(filePath, 'utf8');
    const pages = splitTextIntoPages(raw);
    return {
      totalPages: pages.length,
      getPage(pageNumber: number): Promise<ExtractedPage> {
        return Promise.resolve({
          pageNumber,
          nativeText: pages[pageNumber - 1] ?? '',
          defaultChunkType: 'text',
          needsVisualTranscription: false,
        });
      },
    };
  }

  if (mime === 'text/csv' || mime === 'application/csv') {
    const raw = await readFile(filePath, 'utf8');
    const rows = parseCsvRows(raw);
    const pages = tableRowsToPages(rows);
    return {
      totalPages: pages.length,
      getPage(pageNumber: number): Promise<ExtractedPage> {
        return Promise.resolve({
          pageNumber,
          nativeText: pages[pageNumber - 1] ?? '',
          defaultChunkType: 'table',
          needsVisualTranscription: false,
        });
      },
    };
  }

  if (
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    const workbook = XLSX.readFile(filePath, { cellDates: true });
    const pages: string[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1');
      if (range.e.c > 255 || (range.e.r + 1) * (range.e.c + 1) > 250000)
        throw new Error('Spreadsheet cell limit exceeded');
      const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
      });
      const stringRows = rawRows
        .map((r) =>
          r.map((cell) => {
            if (cell == null) return '';
            if (cell instanceof Date) return cell.toISOString();
            if (
              typeof cell === 'string' ||
              typeof cell === 'number' ||
              typeof cell === 'boolean'
            ) {
              return String(cell).trim();
            }
            return JSON.stringify(cell);
          }),
        )
        .filter((r) => r.some((cell) => cell.length > 0));
      pages.push(...tableRowsToPages(stringRows, `## Sheet: ${sheetName}`));
    }
    return {
      totalPages: pages.length,
      getPage(pageNumber: number): Promise<ExtractedPage> {
        return Promise.resolve({
          pageNumber,
          nativeText: pages[pageNumber - 1] ?? '',
          defaultChunkType: 'table',
          needsVisualTranscription: false,
        });
      },
    };
  }

  if (
    mime === 'application/msword' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/vnd.ms-powerpoint' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    try {
      const pdfPath = await convertOfficeToPdf(filePath, tempDir);
      return await createPdfPlan(pdfPath, tempDir);
    } catch (error) {
      if (
        mime ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        mime ===
          'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      ) {
        const kind = mime.endsWith('document') ? 'docx' : 'pptx';
        const pages = await extractOoxmlTextPages(filePath, kind);
        return {
          totalPages: pages.length,
          getPage(pageNumber: number): Promise<ExtractedPage> {
            return Promise.resolve({
              pageNumber,
              nativeText: pages[pageNumber - 1] ?? '',
              defaultChunkType: 'text',
              needsVisualTranscription: false,
            });
          },
        };
      }
      throw error;
    }
  }

  throw new Error(`Unsupported document MIME type: ${mimeType}`);
}
