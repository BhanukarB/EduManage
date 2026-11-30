import { StorageEntityType } from '../enums/storage.enum';

export interface StorageConfig {
  region: string;
  bucket: string;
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
