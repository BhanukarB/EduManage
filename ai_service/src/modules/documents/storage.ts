import { BadRequestException, Injectable } from '@nestjs/common';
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
  uploadUrl(key: string, size: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: 'application/pdf',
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
