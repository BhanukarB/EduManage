import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  extensionForMime,
  inferMimeType,
  validateMagicBytes,
} from '../src/modules/documents/formats';
import {
  createExtractionPlan,
  parseCsvRows,
} from '../src/modules/processing/document-extractor';
import { QueuePublisher } from '../src/modules/jobs/queue';
import { config } from '../src/modules/common/config';

describe('Document formats, local extraction & queue routing', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'edbook-fmt-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('infers mime types, extensions, and validates magic bytes for supported formats', () => {
    expect(inferMimeType('slides.pptx')).toContain('presentationml');
    expect(extensionForMime('text/csv')).toBe('.csv');
    expect(validateMagicBytes(Buffer.from('%PDF-1.7'), 'application/pdf')).toBe(
      true,
    );
    expect(
      validateMagicBytes(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        'image/png',
      ),
    ).toBe(true);
    expect(
      validateMagicBytes(
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe(true);
    expect(
      validateMagicBytes(Buffer.from('hello,world\n1,2'), 'text/csv'),
    ).toBe(true);
    expect(
      validateMagicBytes(Buffer.from([0x00, 0x01, 0x02]), 'text/plain'),
    ).toBe(false);
  });

  it('parses RFC-4180 CSV and extracts TXT, CSV, XLSX, DOCX, PPTX locally without LLM', async () => {
    const csvRows = parseCsvRows('name,note\r\n"Ada, L.","Said ""hi"""\r\n');
    expect(csvRows).toEqual([
      ['name', 'note'],
      ['Ada, L.', 'Said "hi"'],
    ]);

    const txtPath = join(dir, 'notes.txt');
    await writeFile(txtPath, 'Newton first law of motion.');
    const txtPlan = await createExtractionPlan(txtPath, 'text/plain', dir);
    expect(txtPlan.totalPages).toBe(1);
    const txtPage = await txtPlan.getPage(1);
    expect(txtPage.needsVisualTranscription).toBe(false);
    expect(txtPage.nativeText).toContain('Newton');

    const csvPath = join(dir, 'data.csv');
    await writeFile(csvPath, 'Element,Symbol\nHydrogen,H\nHelium,He\n');
    const csvPlan = await createExtractionPlan(csvPath, 'text/csv', dir);
    const csvPage = await csvPlan.getPage(1);
    expect(csvPage.defaultChunkType).toBe('table');
    expect(csvPage.needsVisualTranscription).toBe(false);
    expect(csvPage.nativeText).toContain('| Hydrogen | H |');

    const xlsxPath = join(dir, 'sheet.xlsx');
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Topic', 'Score'],
      ['Algebra', 95],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Grades');
    XLSX.writeFile(wb, xlsxPath);
    const xlsxPlan = await createExtractionPlan(
      xlsxPath,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dir,
    );
    const xlsxPage = await xlsxPlan.getPage(1);
    expect(xlsxPage.defaultChunkType).toBe('table');
    expect(xlsxPage.needsVisualTranscription).toBe(false);
    expect(xlsxPage.nativeText).toContain('## Sheet: Grades');
    expect(xlsxPage.nativeText).toContain('| Algebra | 95 |');

    const docxZip = new JSZip();
    docxZip.file(
      'word/document.xml',
      '<w:document><w:body><w:p><w:r><w:t>Photosynthesis converts light.</w:t></w:r></w:p></w:body></w:document>',
    );
    const docxPath = join(dir, 'doc.docx');
    await writeFile(
      docxPath,
      await docxZip.generateAsync({ type: 'nodebuffer' }),
    );
    const docxPlan = await createExtractionPlan(
      docxPath,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      dir,
    );
    const docxPage = await docxPlan.getPage(1);
    expect(docxPage.nativeText).toContain('Photosynthesis converts light.');
  });

  it('routes document-ingestion jobs to AI_INGESTION_QUEUE_URL and other jobs to AI_QUEUE_URL', () => {
    const prevIngest = config.AI_INGESTION_QUEUE_URL;
    const prevMain = config.AI_QUEUE_URL;
    config.AI_INGESTION_QUEUE_URL =
      'https://sqs.ap-southeast-2.amazonaws.com/123456789012/ingest';
    config.AI_QUEUE_URL =
      'https://sqs.ap-southeast-2.amazonaws.com/123456789012/main';

    try {
      const publisher = new QueuePublisher();
      expect(publisher.queueUrlFor('document-ingestion')).toBe(
        config.AI_INGESTION_QUEUE_URL,
      );
      expect(publisher.queueUrlFor('question-generation')).toBe(
        config.AI_QUEUE_URL,
      );
      expect(publisher.queueUrlFor('embedding-generation')).toBe(
        config.AI_QUEUE_URL,
      );
      publisher.onModuleDestroy();
    } finally {
      config.AI_INGESTION_QUEUE_URL = prevIngest;
      config.AI_QUEUE_URL = prevMain;
    }
  });
});
