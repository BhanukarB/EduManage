import { StorageEntityType } from '../enums/storage.enum';
import type { Readable } from 'stream';

export interface StorageConfig {
  region: string;
  bucket: string;
  publicBucket: string;
  publicBaseUrl: string;
  prefixes: Record<StorageEntityType, string>;
  uploadUrlExpirySeconds: number;
  downloadUrlExpirySeconds: number;
  maxFileSizeBytes: number;
}

export interface StorageActor {
  uid: string;
  roles?: string[];
  orgId?: string | null;
  branchId?: string | null;
}

export interface VerifyUploadOptions {
  objectKey: string;
  entityType: StorageEntityType;
  actorId: string;
  targetEntityId?: string;
  targetOrgId: string | null;
}

export interface StoredObject {
  body: Readable;
  contentLength?: number;
  contentType: string;
}
