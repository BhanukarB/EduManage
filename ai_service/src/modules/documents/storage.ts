import { remainingTimeout } from '../common/deadline';
import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import {
  HeadObjectCommand,
  CopyObjectCommand,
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
  async inspectUpload(key: string): Promise<{
    hash: string;
    head: Buffer;
    size: number;
    etag: string;
    version?: string;
  }> {
    const controller = new AbortController();
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: controller.signal },
      );
      if (
        !object.Body ||
        !object.ETag ||
        !object.ContentLength ||
        object.ContentLength > config.AI_UPLOAD_BYTES
      )
        throw new BadRequestException('Invalid upload size');
      const head = Buffer.alloc(64),
        hash = createHash('sha256');
      let size = 0;
      for await (const chunk of object.Body.transformToWebStream() as unknown as AsyncIterable<Uint8Array>) {
        if (size + chunk.length > object.ContentLength)
          throw new BadRequestException('Upload size mismatch');
        if (size < head.length)
          head.set(chunk.subarray(0, head.length - size), size);
        hash.update(chunk);
        size += chunk.length;
      }
      if (size !== object.ContentLength)
        throw new BadRequestException('Incomplete upload');
      return {
        hash: hash.digest('hex'),
        head: head.subarray(0, Math.min(64, size)),
        size,
        etag: object.ETag,
        version: object.VersionId,
      };
    } finally {
      controller.abort();
    }
  }

  async copyUpload(
    source: string,
    key: string,
    type: string,
    etag: string,
    version?: string,
  ): Promise<void> {
    const path = [this.bucket, ...source.split('/')]
      .map(encodeURIComponent)
      .join('/');
    try {
      await this.client.send(
        new CopyObjectCommand({
          Bucket: this.bucket,
          Key: key,
          CopySource:
            path + (version ? '?versionId=' + encodeURIComponent(version) : ''),
          CopySourceIfMatch: etag,
          IfNoneMatch: '*',
          MetadataDirective: 'REPLACE',
          ContentType: type,
        }),
      );
    } catch (error) {
      if (!(error instanceof Error && error.name === 'PreconditionFailed'))
        throw error;
      // A source precondition failure is only safe if the immutable destination exists.
      await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
    }
  }
  async downloadToFile(
    key: string,
    destPath: string,
    max = config.AI_UPLOAD_BYTES,
  ): Promise<{ bytes: number; contentType?: string }> {
    const control = new AbortController();
    const r = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      {
        abortSignal: AbortSignal.any([
          control.signal,
          AbortSignal.timeout(remainingTimeout(120000)),
        ]),
      },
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
        { abortSignal: AbortSignal.timeout(remainingTimeout(60000)) },
      );
    } catch (e) {
      if (!(e instanceof Error && e.name === 'PreconditionFailed')) throw e;
    }
  }
}
