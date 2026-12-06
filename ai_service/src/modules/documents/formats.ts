import { open } from 'node:fs/promises';
import { extname } from 'node:path';

export const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/tiff': '.tiff',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'text/csv': '.csv',
  'application/csv': '.csv',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    '.pptx',
  'text/plain': '.txt',
};

export const EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.tiff': 'image/tiff',
  '.tif': 'image/tiff',
  '.doc': 'application/msword',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.csv': 'text/csv',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
};

export const SUPPORTED_MIME_TYPES = Object.keys(MIME_TO_EXT) as [
  string,
  ...string[],
];

export function extensionForMime(mimeType: string): string {
  return MIME_TO_EXT[mimeType.toLowerCase()] ?? '.bin';
}

export function inferMimeType(
  fileName?: string | null,
  explicitMime?: string | null,
): string {
  if (explicitMime && MIME_TO_EXT[explicitMime.toLowerCase()]) {
    return explicitMime.toLowerCase();
  }
  if (fileName) {
    const ext = extname(fileName).toLowerCase();
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return 'application/pdf';
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

export function validateMagicBytes(head: Buffer, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  if (mime === 'application/pdf') {
    return head.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mime === 'image/png') {
    return (
      head.length >= 8 &&
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47
    );
  }
  if (mime === 'image/jpeg') {
    return (
      head.length >= 3 &&
      head[0] === 0xff &&
      head[1] === 0xd8 &&
      head[2] === 0xff
    );
  }
  if (mime === 'image/gif') {
    const sig = head.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      head.length >= 12 &&
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/tiff') {
    return (
      head.length >= 4 &&
      ((head[0] === 0x49 &&
        head[1] === 0x49 &&
        head[2] === 0x2a &&
        head[3] === 0x00) ||
        (head[0] === 0x4d &&
          head[1] === 0x4d &&
          head[2] === 0x00 &&
          head[3] === 0x2a))
    );
  }
  if (
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return (
      head.length >= 4 &&
      head[0] === 0x50 &&
      head[1] === 0x4b &&
      (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07)
    );
  }
  if (
    mime === 'application/msword' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.ms-powerpoint'
  ) {
    return (
      head.length >= 8 &&
      head[0] === 0xd0 &&
      head[1] === 0xcf &&
      head[2] === 0x11 &&
      head[3] === 0xe0
    );
  }
  if (
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime === 'application/csv'
  ) {
    return head.length > 0 && !head.includes(0x00);
  }
  return false;
}

export async function readHeadBytes(
  filePath: string,
  length = 64,
): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}
