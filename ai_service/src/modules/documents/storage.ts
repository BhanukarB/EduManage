import { BadRequestException, Injectable } from '@nestjs/common';
import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config, required } from '../common/config';
@Injectable()
export class Storage {
  private readonly client = new S3Client({
    region: config.AI_STORAGE_REGION ?? config.AI_REGION,
  });
  private get bucket(): string {
    return required(config.AI_BUCKET, 'AI_BUCKET');
  }
  uploadUrl(
    key: string,
    size: number,
    mimeType = 'application/pdf',
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: mimeType,
        ContentLength: size,
        IfNoneMatch: '*',
      }),
      {
        expiresIn: config.AI_SIGNED_URL_SECONDS,
        signableHeaders: new Set([
          'content-length',
          'content-type',
          'if-none-match',
        ]),
      },
    );
  }
  url(key: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: config.AI_SIGNED_URL_SECONDS },
    );
  }
  async bytes(key: string, max = config.AI_UPLOAD_BYTES): Promise<Buffer> {
    const control = new AbortController();
    const r = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { abortSignal: control.signal },
    );
    if (!r.Body || !r.ContentLength || r.ContentLength > max) {
      control.abort();
      throw new BadRequestException('Object size outside permitted range');
    }
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of r.Body.transformToWebStream() as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > max) {
        control.abort();
        throw new BadRequestException('Object exceeds limit');
      }
      parts.push(Buffer.from(chunk));
    }
    return Buffer.concat(parts);
  }
  async downloadToFile(
    key: string,
    destPath: string,
    max = config.AI_UPLOAD_BYTES,
  ): Promise<{ bytes: number; contentType?: string }> {
    const control = new AbortController();
    const r = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { abortSignal: control.signal },
    );
    if (!r.Body || !r.ContentLength || r.ContentLength > max) {
      control.abort();
      throw new BadRequestException('Object size outside permitted range');
    }
    const stream = createWriteStream(destPath);
    let size = 0;
    try {
      for await (const chunk of r.Body.transformToWebStream() as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > max) {
          control.abort();
          throw new BadRequestException('Object exceeds limit');
        }
        if (!stream.write(chunk)) {
          await new Promise<void>((resolve, reject) => {
            stream.once('drain', resolve);
            stream.once('error', reject);
          });
        }
      }
      await new Promise<void>((resolve, reject) => {
        stream.end(resolve);
        stream.once('error', reject);
      });
      return { bytes: size, contentType: r.ContentType };
    } catch (error) {
      stream.destroy();
      await unlink(destPath).catch(() => undefined);
      throw error;
    }
  }
  async putImmutable(key: string, data: Buffer, type: string): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: data,
          ContentType: type,
          IfNoneMatch: '*',
        }),
      );
    } catch (e) {
      if (!(e instanceof Error && e.name === 'PreconditionFailed')) throw e;
    }
  }
}
