import {
  BadRequestException,
  BadGatewayException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import { Logger } from '../../logger';
import { PermissionEnum } from '../../utils/constants/permissions';
import { StorageEntityType } from './enums/storage.enum';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_STUDY_MATERIAL_MIME_TYPES,
  CreateUploadUrlDto,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DownloadUrlResponseDto,
  UploadUrlResponseDto,
} from './dto/storage.dto';
import { StorageActor, StorageConfig, StoredObject, VerifyUploadOptions } from './interfaces/storage.interface';
import { StorageRepository } from './storage.repository';

export const S3_CLIENT = Symbol('S3_CLIENT');

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const ABANDONED_GRACE_MS = 60 * 60 * 1000;

export function detectImageMimeType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function normalizePrefix(prefix: string | undefined, fallback: string): string {
  const value = (prefix ?? fallback).trim().replace(/^\/+/, '');
  return value.endsWith('/') ? value : `${value}/`;
}

export function loadStorageConfig(): StorageConfig {
  const region = process.env.AWS_REGION?.trim() ?? '';
  const bucket = process.env.AWS_S3_BUCKET?.trim() ?? '';
  const publicBucket = process.env.AWS_S3_PUBLIC_BUCKET?.trim() || bucket;
  const publicBaseUrl = (
    process.env.AWS_S3_CDN_URL?.trim() ||
    process.env.AWS_S3_PUBLIC_BASE_URL?.trim() ||
    `https://${publicBucket}.s3.${region}.amazonaws.com`
  ).replace(/\/+$/, '');
  const uploadUrlExpirySeconds = Number(process.env.AWS_S3_UPLOAD_URL_EXPIRY ?? 300);
  const downloadUrlExpirySeconds = Number(process.env.AWS_S3_DOWNLOAD_URL_EXPIRY ?? 900);
  const maxFileSizeBytes = Number(process.env.AWS_S3_MAX_FILE_SIZE_BYTES ?? DEFAULT_MAX_FILE_SIZE_BYTES);

  if (!region) {
    throw new Error('Missing required environment variable: AWS_REGION');
  }
  if (!bucket) {
    throw new Error('Missing required environment variable: AWS_S3_BUCKET');
  }
  if (!Number.isFinite(uploadUrlExpirySeconds) || uploadUrlExpirySeconds <= 0) {
    throw new Error('AWS_S3_UPLOAD_URL_EXPIRY must be a positive number');
  }
  if (!Number.isFinite(downloadUrlExpirySeconds) || downloadUrlExpirySeconds <= 0) {
    throw new Error('AWS_S3_DOWNLOAD_URL_EXPIRY must be a positive number');
  }
  if (!Number.isFinite(maxFileSizeBytes) || maxFileSizeBytes <= 0) {
    throw new Error('AWS_S3_MAX_FILE_SIZE_BYTES must be a positive number');
  }

  return {
    region,
    bucket,
    publicBucket,
    publicBaseUrl,
    prefixes: {
      [StorageEntityType.ORGANISATION]: normalizePrefix(process.env.AWS_S3_ORGANISATION_PREFIX, 'organisations/'),
      [StorageEntityType.ORG_PAGE]: normalizePrefix(process.env.AWS_S3_ORG_PAGE_PREFIX, 'org-pages/'),
      [StorageEntityType.USER]: normalizePrefix(process.env.AWS_S3_USER_PREFIX, 'users/'),
      [StorageEntityType.BRANCH]: normalizePrefix(process.env.AWS_S3_BRANCH_PREFIX, 'branches/'),
      [StorageEntityType.STUDY_MATERIAL]: normalizePrefix(process.env.AWS_S3_STUDY_MATERIAL_PREFIX, 'study-materials/'),
    },
    uploadUrlExpirySeconds,
    downloadUrlExpirySeconds,
    maxFileSizeBytes,
  };
}

@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name);
  private readonly config: StorageConfig;
  private nextRateLimitSweep = 0;
  private readonly rateLimitWindows = new Map<string, number[]>();
  private readonly publishedImageCache = new Map<string, { url: string; expiresAt: number }>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(S3_CLIENT) private readonly s3Client: S3Client,
    private readonly storageRepository: StorageRepository,
  ) {
    this.config = loadStorageConfig();
  }

  onModuleInit(): void {
    this.logger.log(
      `S3 storage configured for bucket "${this.config.bucket}" in region "${this.config.region}"`,
    );
    this.cleanupTimer = setInterval(() => {
      void this.cleanupAbandonedUploads().catch((err) => {
        this.logger.error('Abandoned upload cleanup failed', err);
      });
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  async requestUploadUrl(
    dto: CreateUploadUrlDto,
    actor: StorageActor,
    permissions: string[] = [],
  ): Promise<UploadUrlResponseDto> {
    this.enforceRateLimit(actor.uid);
    this.validateFileDeclaration(dto.contentType, dto.fileSize, dto.entityType);

    const scope = await this.authorizeUpload(dto.entityType, dto.entityId, actor, permissions);
    const uploadId = randomUUID();
    const extension = MIME_TO_EXTENSION[dto.contentType];
    const objectKey = this.buildObjectKey(dto.entityType, scope.orgId, dto.entityId, uploadId, extension);
    const expiresAtMs = String(Date.now() + this.config.uploadUrlExpirySeconds * 1000);

    const metadataFields: Record<string, string> = {
      'Content-Type': dto.contentType,
      'x-amz-meta-upload-id': uploadId,
      'x-amz-meta-entity-type': dto.entityType,
      'x-amz-meta-entity-id': dto.entityId ?? 'pending',
      'x-amz-meta-org-id': scope.orgId ?? 'none',
      'x-amz-meta-uploaded-by': actor.uid,
      'x-amz-meta-content-type': dto.contentType,
      'x-amz-meta-expires-at': expiresAtMs,
    };

    const isPublicEntity = dto.entityType === StorageEntityType.ORG_PAGE;
    const targetBucket = isPublicEntity ? this.config.publicBucket : this.config.bucket;

    const presigned = await createPresignedPost(this.s3Client, {
      Bucket: targetBucket,
      Key: objectKey,
      Conditions: [
        ['content-length-range', 1, this.config.maxFileSizeBytes],
        ...Object.entries(metadataFields).map(([field, value]): ['eq', string, string] => ['eq', `$${field}`, value]),
      ],
      Fields: metadataFields,
      Expires: this.config.uploadUrlExpirySeconds,
    });

    this.logger.log(`Issued presigned upload URL for ${dto.entityType} upload ${uploadId} by user ${actor.uid}`);

    return {
      uploadUrl: presigned.url,
      key: objectKey,
      method: 'POST',
      fields: presigned.fields,
      expiresIn: this.config.uploadUrlExpirySeconds,
      uploadId,
      ...(isPublicEntity ? { publicUrl: `${this.config.publicBaseUrl}/${objectKey}` } : {}),
    };
  }

  async getPresignedDownloadUrl(objectKey: string | null | undefined): Promise<string | null> {
    if (!objectKey || !this.isManagedObjectKey(objectKey)) {
      return null;
    }

    const command = new GetObjectCommand({
      Bucket: this.config.bucket,
      Key: objectKey,
    });

    return getSignedUrl(this.s3Client, command, {
      expiresIn: this.config.downloadUrlExpirySeconds,
    });
  }

  async getStoredObject(objectKey: string): Promise<StoredObject> {
    const normalizedKey = this.normalizeObjectKey(objectKey);
    if (!normalizedKey || !this.isKeyForEntityType(normalizedKey, StorageEntityType.STUDY_MATERIAL)) {
      throw new BadRequestException('Invalid study material object key');
    }

    if (objectKey.startsWith(`${this.config.publicBaseUrl}/`)) {
      const response = await fetch(`${this.config.publicBaseUrl}/${normalizedKey}`, {
        cache: 'no-store',
      });
      if (!response.ok || !response.body) {
        throw new BadGatewayException('The legacy study material could not be read from storage');
      }
      const rawLength = response.headers.get('content-length');
      const contentLength = rawLength ? Number(rawLength) : undefined;
      return {
        body: Readable.fromWeb(response.body as unknown as import('stream/web').ReadableStream),
        contentType: response.headers.get('content-type') ?? 'application/octet-stream',
        ...(contentLength !== undefined && Number.isFinite(contentLength) ? { contentLength } : {}),
      };
    }

    const response = await this.s3Client.send(
      new GetObjectCommand({ Bucket: this.config.bucket, Key: normalizedKey }),
    );
    if (!response.Body) {
      throw new NotFoundException('Study material file not found');
    }

    return {
      body: response.Body as NodeJS.ReadableStream as import('stream').Readable,
      contentType: response.ContentType ?? 'application/octet-stream',
      ...(response.ContentLength !== undefined ? { contentLength: response.ContentLength } : {}),
    };
  }

  async getAuthorizedDownloadUrl(objectKey: string, actor: StorageActor): Promise<DownloadUrlResponseDto> {
    if (!objectKey || !this.isManagedObjectKey(objectKey)) {
      throw new BadRequestException('Invalid storage object key');
    }

    const entityType = this.resolveEntityTypeFromKey(objectKey);
    if (!entityType) {
      throw new BadRequestException('Unrecognised storage key prefix');
    }

    const isSuperAdmin = actor.roles?.includes('super_admin') ?? false;
    if (!isSuperAdmin) {
      const allowed = await this.canAccessKey(entityType, objectKey, actor);
      if (!allowed) {
        throw new ForbiddenException('You do not have access to this image');
      }
    }

    const downloadUrl = await this.getPresignedDownloadUrl(objectKey);
    if (!downloadUrl) {
      throw new NotFoundException('Image not found');
    }

    return {
      key: objectKey,
      downloadUrl,
      expiresIn: this.config.downloadUrlExpirySeconds,
    };
  }

  async verifyUpload(options: VerifyUploadOptions): Promise<void> {
    const { objectKey, entityType, actorId, targetEntityId, targetOrgId } = options;

    if (!this.isKeyForEntityType(objectKey, entityType)) {
      throw new BadRequestException('Invalid object key prefix for target entity');
    }

    const alreadyReferenced = await this.storageRepository.isKeyReferenced(objectKey);
    if (alreadyReferenced) {
      throw new BadRequestException('Upload authorisation has already been used');
    }

    let head;
    try {
      head = await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.config.bucket,
          Key: objectKey,
        }),
      );
    } catch {
      throw new BadRequestException('Uploaded image was not found in storage');
    }

    const metadata = head.Metadata ?? {};
    const metaEntityType = metadata['entity-type'];
    const metaEntityId = metadata['entity-id'];
    const metaOrgId = metadata['org-id'];
    const metaUploadedBy = metadata['uploaded-by'];
    const metaContentType = metadata['content-type'];
    const metaExpiresAt = Number(metadata['expires-at']);

    if (!metaEntityType || !metaUploadedBy || !metaContentType || !Number.isFinite(metaExpiresAt)) {
      throw new BadRequestException('Unregistered or invalid S3 object key');
    }
    if (metaExpiresAt < Date.now()) {
      throw new BadRequestException('Upload authorisation has expired');
    }
    if (metaEntityType !== entityType) {
      throw new ForbiddenException('Upload authorisation does not match entity type');
    }
    if (metaUploadedBy !== actorId) {
      throw new ForbiddenException('Upload authorisation belongs to another user');
    }
    if (metaEntityId && metaEntityId !== 'pending') {
      if (!targetEntityId || metaEntityId !== targetEntityId) {
        throw new ForbiddenException('Upload authorisation is bound to a different entity');
      }
    }
    if (metaOrgId && metaOrgId !== 'none' && targetOrgId && metaOrgId !== targetOrgId) {
      throw new ForbiddenException('Upload authorisation belongs to a different organisation');
    }

    const contentLength = head.ContentLength ?? 0;
    if (contentLength <= 0 || contentLength > this.config.maxFileSizeBytes) {
      await this.safeDeleteObject(objectKey);
      throw new BadRequestException('Uploaded image size exceeds permitted limits');
    }

    const headerBytes = await this.readObjectHeaderBytes(objectKey);
    const detectedMime = detectImageMimeType(headerBytes);
    if (entityType === StorageEntityType.STUDY_MATERIAL) {
      const allowed = ALLOWED_STUDY_MATERIAL_MIME_TYPES.includes(metaContentType as never);
      const imageType = ALLOWED_IMAGE_MIME_TYPES.includes(metaContentType as never);
      if (!allowed || (imageType && detectedMime !== metaContentType)) {
        await this.safeDeleteObject(objectKey);
        throw new BadRequestException('Uploaded file content does not match its declared type');
      }
      return;
    }
    if (!detectedMime || detectedMime !== metaContentType) {
      await this.safeDeleteObject(objectKey);
      throw new BadRequestException('Uploaded file content does not match a permitted image format (JPEG, PNG, WebP)');
    }
  }

  async deleteIfUnreferenced(objectKey: string | null | undefined): Promise<void> {
    if (!objectKey || !this.isManagedObjectKey(objectKey)) return;
    const referenced = await this.storageRepository.isKeyReferenced(objectKey);
    if (referenced) return;

    await this.safeDeleteObject(objectKey);
  }

  async cleanupAbandonedUploads(cutoffDate = new Date(Date.now() - ABANDONED_GRACE_MS)): Promise<number> {
    let cleaned = 0;

    for (const [entity, prefix] of Object.entries(this.config.prefixes)) {
      const gallery = entity === StorageEntityType.ORG_PAGE;
      const bucket = gallery ? this.config.publicBucket : this.config.bucket;
      let continuation: string | undefined;
      do {
        const page = await this.s3Client.send(new ListObjectsV2Command({
          Bucket: bucket, Prefix: prefix, MaxKeys: 200, ContinuationToken: continuation,
        }));
        const candidates: string[] = [];
        for (const { Key: key, LastModified } of page.Contents ?? []) {
          if (!key || !LastModified || LastModified >= cutoffDate) continue;
          // Older gallery uploads went directly under the organisation UUID.
          const legacyGallery = gallery && /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpe?g|webp)$/i.test(key.slice(prefix.length));
          if (key.includes('/pending/') || legacyGallery) candidates.push(key);
        }
        if (candidates.length) {
          const referenced = await this.storageRepository.findReferencedKeys(candidates, gallery);
          for (const key of candidates) {
            if (!referenced.has(key) && await this.safeDeleteObject(key, bucket)) cleaned++;
          }
        }
        continuation = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (continuation);
    }

    if (cleaned > 0) {
      this.logger.log(`Cleaned up ${cleaned} abandoned S3 upload(s)`);
    }
    return cleaned;
  }

  isManagedObjectKey(objectKey: string): boolean {
    if (!objectKey || objectKey.includes('..') || objectKey.startsWith('/')) {
      return false;
    }
    return Object.values(this.config.prefixes).some((prefix) => objectKey.startsWith(prefix));
  }

  normalizeObjectKey(value: string): string {
    if (!value || this.isManagedObjectKey(value)) {
      return value;
    }
    try {
      const parsed = new URL(value);
      const pathKey = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      if (this.isManagedObjectKey(pathKey)) {
        return pathKey;
      }
      const bucketPrefix = `${this.config.bucket}/`;
      if (pathKey.startsWith(bucketPrefix)) {
        const stripped = pathKey.slice(bucketPrefix.length);
        if (this.isManagedObjectKey(stripped)) {
          return stripped;
        }
      }
    } catch {
      // Not a URL; return as-is
    }
    return value;
  }

  toPublicImageUrl(value: string): string {
    if (!value) {
      return value;
    }
    const basePrefix = `${this.config.publicBaseUrl}/`;
    if (value.startsWith(basePrefix)) {
      const [withoutQuery] = value.split('?');
      return withoutQuery;
    }
    if (value.startsWith('http://') || value.startsWith('https://')) {
      if (value.includes('X-Amz-Signature=') || value.includes('X-Amz-Credential=')) {
        const extracted = this.normalizeObjectKey(value);
        if (extracted && this.isKeyForEntityType(extracted, StorageEntityType.ORG_PAGE)) {
          return `${basePrefix}${extracted}`;
        }
        return '';
      }
      return value;
    }
    if (this.isKeyForEntityType(value, StorageEntityType.ORG_PAGE)) {
      return `${basePrefix}${value}`;
    }
    return '';
  }

  /**
   * Publishes an explicitly published image (e.g. org logo or faculty photo) to the public bucket
   * and returns its stable CDN/public URL, without exposing private bucket keys or presigned URLs.
   */
  async publishImageToPublic(value: string | null | undefined, orgId: string, folder: string): Promise<string | null> {
    if (!value) {
      return null;
    }

    const directPublic = this.toPublicImageUrl(value);
    if (directPublic) {
      return directPublic;
    }

    const key = this.normalizeObjectKey(value);
    if (!key || !this.isManagedObjectKey(key)) {
      return null;
    }

    // Ensure the private key belongs to this organisation before copying to public bucket.
    const belongsToOrg =
      key.startsWith(`${this.config.prefixes[StorageEntityType.ORGANISATION]}${orgId}/`) ||
      key.startsWith(`${this.config.prefixes[StorageEntityType.USER]}${orgId}/`) ||
      key.startsWith(`${this.config.prefixes[StorageEntityType.BRANCH]}${orgId}/`);
    if (!belongsToOrg) {
      return null;
    }

    const fileName = key.split('/').pop();
    if (!fileName) {
      return null;
    }

    const publicPrefix = this.config.prefixes[StorageEntityType.ORG_PAGE];
    const targetKey = `${publicPrefix}${orgId}/${folder}/${fileName}`;
    const targetUrl = `${this.config.publicBaseUrl}/${targetKey}`;

    if (this.config.publicBucket === this.config.bucket && key === targetKey) {
      return targetUrl;
    }

    const cached = this.publishedImageCache.get(targetKey);
    if (cached) {
      if (cached.expiresAt > Date.now()) {
        return cached.url;
      }
      this.publishedImageCache.delete(targetKey);
    }

    try {
      await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.config.publicBucket,
          Key: targetKey,
        }),
      );
      return this.cachePublishedImage(targetKey, targetUrl);
    } catch {
      // Not yet in public bucket; copy from private bucket.
    }

    try {
      await this.s3Client.send(
        new CopyObjectCommand({
          Bucket: this.config.publicBucket,
          Key: targetKey,
          CopySource: `${this.config.bucket}/${key}`,
        }),
      );
      return this.cachePublishedImage(targetKey, targetUrl);
    } catch (error) {
      this.logger.warn(`Could not publish image ${key} to public bucket: ${String(error)}`);
      return null;
    }
  }

  private cachePublishedImage(targetKey: string, targetUrl: string): string {
    if (this.publishedImageCache.size >= 2000) {
      const oldestKey = this.publishedImageCache.keys().next().value;
      if (oldestKey !== undefined) this.publishedImageCache.delete(oldestKey);
    }
    this.publishedImageCache.set(targetKey, {
      url: targetUrl,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    return targetUrl;
  }

  private isKeyForEntityType(objectKey: string, entityType: StorageEntityType): boolean {
    return this.isManagedObjectKey(objectKey) && objectKey.startsWith(this.config.prefixes[entityType]);
  }

  private resolveEntityTypeFromKey(objectKey: string): StorageEntityType | null {
    for (const [type, prefix] of Object.entries(this.config.prefixes) as [StorageEntityType, string][]) {
      if (objectKey.startsWith(prefix)) return type;
    }
    return null;
  }

  private validateFileDeclaration(contentType: string, fileSize: number, entityType?: StorageEntityType): void {
    const allowedMimeTypes =
      entityType === StorageEntityType.STUDY_MATERIAL
        ? ALLOWED_STUDY_MATERIAL_MIME_TYPES
        : ALLOWED_IMAGE_MIME_TYPES;

    if (!allowedMimeTypes.includes(contentType as never)) {
      throw new BadRequestException(
        entityType === StorageEntityType.STUDY_MATERIAL
          ? 'Only PDF, image (JPEG, PNG, WebP), text, Word, PowerPoint, and Excel files are supported'
          : 'Only JPEG, PNG, and WebP images are supported',
      );
    }
    if (!Number.isInteger(fileSize) || fileSize < 1 || fileSize > this.config.maxFileSizeBytes) {
      throw new BadRequestException(
        `File size must be between 1 byte and ${this.config.maxFileSizeBytes} bytes`,
      );
    }
  }

  private enforceRateLimit(userId: string): void {
    const now = Date.now();
    if (now >= this.nextRateLimitSweep) {
      for (const [id, timestamps] of this.rateLimitWindows) {
        if (now - timestamps[timestamps.length - 1] >= RATE_LIMIT_WINDOW_MS) this.rateLimitWindows.delete(id);
      }
      this.nextRateLimitSweep = now + RATE_LIMIT_WINDOW_MS;
    }
    const recent = (this.rateLimitWindows.get(userId) ?? []).filter(
      (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
    );
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      throw new HttpException('Too many upload requests. Please wait a moment and try again.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.rateLimitWindows.set(userId, recent);
  }

  private buildObjectKey(
    entityType: StorageEntityType,
    orgId: string | null,
    entityId: string | undefined,
    uploadId: string,
    extension: string,
  ): string {
    const prefix = this.config.prefixes[entityType];
    const fileUuid = randomUUID();

    if (entityType === StorageEntityType.ORG_PAGE && entityId) {
      return `${prefix}${entityId}/pending/${uploadId}/${fileUuid}.${extension}`;
    }
    if (entityType === StorageEntityType.ORGANISATION || entityType === StorageEntityType.ORG_PAGE) {
      return entityId
        ? `${prefix}${entityId}/${fileUuid}.${extension}`
        : `${prefix}pending/${uploadId}/${fileUuid}.${extension}`;
    }

    const tenantSegment = orgId ?? 'global';
    if (entityType === StorageEntityType.STUDY_MATERIAL) {
      return `${prefix}${tenantSegment}/${entityId ?? 'general'}/${fileUuid}.${extension}`;
    }
    return entityId
      ? `${prefix}${tenantSegment}/${entityId}/${fileUuid}.${extension}`
      : `${prefix}${tenantSegment}/pending/${uploadId}/${fileUuid}.${extension}`;
  }

  private async authorizeUpload(
    entityType: StorageEntityType,
    entityId: string | undefined,
    actor: StorageActor,
    permissions: string[],
  ): Promise<{ orgId: string | null }> {
    const roles = actor.roles ?? [];
    const isSuperAdmin = roles.includes('super_admin');
    const isOrgAdmin = roles.includes('org_admin');

    if (entityType === StorageEntityType.ORGANISATION || entityType === StorageEntityType.ORG_PAGE) {
      if (!entityId) {
        if (!isSuperAdmin && !permissions.includes(PermissionEnum.CREATE_ORGANISATION)) {
          throw new ForbiddenException('Only super_admin can upload a logo for a new organisation');
        }
        return { orgId: null };
      }

      const org = await this.storageRepository.findOrganisationScope(entityId);
      if (!org) throw new NotFoundException('Organisation not found');

      if (!isSuperAdmin) {
        if (!isOrgAdmin || actor.orgId !== entityId) {
          throw new ForbiddenException('You cannot upload a logo for another organisation');
        }
      }
      return { orgId: entityId };
    }

    if (entityType === StorageEntityType.STUDY_MATERIAL) {
      if (!isSuperAdmin && !actor.orgId) {
        throw new ForbiddenException('Organisation context is required to upload study material');
      }
      const isAllowedRole =
        isSuperAdmin ||
        isOrgAdmin ||
        roles.includes('branch_manager') ||
        roles.includes('teacher') ||
        permissions.includes(PermissionEnum.CREATE_STUDY_MATERIAL);
      if (!isAllowedRole) {
        throw new ForbiddenException('You do not have permission to upload study material');
      }
      return { orgId: actor.orgId ?? null };
    }

    if (entityType === StorageEntityType.BRANCH) {
      if (!entityId) {
        if (!actor.orgId) {
          throw new ForbiddenException('Organisation context is required to upload a branch logo');
        }
        if (!isSuperAdmin && !isOrgAdmin && !permissions.includes(PermissionEnum.CREATE_BRANCH)) {
          throw new ForbiddenException('You do not have permission to create a branch logo');
        }
        return { orgId: actor.orgId };
      }

      const branch = await this.storageRepository.findBranchScope(entityId);
      if (!branch) throw new NotFoundException('Branch not found');

      if (!isSuperAdmin) {
        if (!isOrgAdmin || actor.orgId !== branch.orgId) {
          throw new ForbiddenException('You cannot upload a logo for a branch outside your organisation');
        }
      }
      return { orgId: branch.orgId };
    }

    if (entityId === actor.uid) {
      const selfUser = await this.storageRepository.findUserScope(actor.uid);
      return { orgId: selfUser?.orgId ?? actor.orgId ?? null };
    }

    if (!isSuperAdmin && !isOrgAdmin) {
      throw new ForbiddenException('You can only upload a profile image for your own account');
    }

    if (entityId) {
      const targetUser = await this.storageRepository.findUserScope(entityId);
      if (!targetUser) throw new NotFoundException('User not found');
      if (!isSuperAdmin && targetUser.orgId !== actor.orgId) {
        throw new ForbiddenException('You cannot upload a profile image for a user in another organisation');
      }
      return { orgId: targetUser.orgId };
    }

    return { orgId: actor.orgId ?? null };
  }

  private async canAccessKey(
    entityType: StorageEntityType,
    objectKey: string,
    actor: StorageActor,
  ): Promise<boolean> {
    if (entityType === StorageEntityType.ORGANISATION || entityType === StorageEntityType.ORG_PAGE) {
      const parts = objectKey.slice(this.config.prefixes[StorageEntityType.ORGANISATION].length).split('/');
      const keyOrgId = parts[0];
      return Boolean(actor.orgId && keyOrgId === actor.orgId);
    }

    if (entityType === StorageEntityType.BRANCH || entityType === StorageEntityType.STUDY_MATERIAL) {
      const parts = objectKey.slice(this.config.prefixes[entityType].length).split('/');
      const keyOrgId = parts[0];
      return Boolean(actor.orgId && keyOrgId === actor.orgId);
    }

    const parts = objectKey.slice(this.config.prefixes[StorageEntityType.USER].length).split('/');
    const keyOrgId = parts[0];
    const keyUserId = parts[1];
    if (keyUserId === actor.uid) return true;
    return Boolean(actor.orgId && keyOrgId === actor.orgId);
  }

  private async readObjectHeaderBytes(objectKey: string): Promise<Uint8Array> {
    const response = await this.s3Client.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: objectKey,
        Range: 'bytes=0-15',
      }),
    );

    if (!response.Body) {
      return new Uint8Array(0);
    }
    return response.Body.transformToByteArray();
  }

  private async safeDeleteObject(objectKey: string, bucket = this.config.bucket): Promise<boolean> {
    try {
      await this.s3Client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: objectKey,
        }),
      );
      const suffix = objectKey.split('/').pop();
      for (const cachedKey of this.publishedImageCache.keys()) {
        if (cachedKey === objectKey || (suffix && cachedKey.endsWith(`/${suffix}`))) {
          this.publishedImageCache.delete(cachedKey);
        }
      }
      return true;
    } catch (error) {
      this.logger.error(`Failed to delete S3 object ${objectKey}`, error);
      return false;
    }
  }
}
