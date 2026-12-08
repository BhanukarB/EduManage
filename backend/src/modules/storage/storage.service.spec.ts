import { afterEach, beforeEach, describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { StorageEntityType } from './enums/storage.enum';
import { detectImageMimeType, loadStorageConfig, StorageService } from './storage.service';
import { StorageRepository } from './storage.repository';
import { UsersService } from '../users/users.service';
import { OrganisationsService } from '../organisations/organisations.service';

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const WEBP_MAGIC = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function makeMockS3(options?: {
  contentLength?: number;
  headerBytes?: Uint8Array;
  missingHead?: boolean;
  failDeleteKey?: string;
  pageSize?: number;
  metadataByKey?: Map<string, Record<string, string>>;
  listItemsByPrefix?: Map<string, Array<{ Key: string; LastModified: Date }>>;
}) {
  const deletedKeys: string[] = [];
  const s3Client = new S3Client({
    region: 'ap-southeast-2',
    credentials: {
      accessKeyId: 'test-access-key',
      secretAccessKey: 'test-secret-key',
    },
  });

  s3Client.send = (async (command: unknown) => {
    if (command instanceof HeadObjectCommand) {
      if (options?.missingHead) {
        throw new Error('NotFound');
      }
      const key = command.input.Key ?? '';
      return {
        ContentLength: options?.contentLength ?? 1024,
        Metadata: options?.metadataByKey?.get(key) ?? {},
      };
    }
    if (command instanceof GetObjectCommand) {
      return {
        Body: {
          transformToByteArray: async () => options?.headerBytes ?? PNG_MAGIC,
        },
      };
    }
    if (command instanceof ListObjectsV2Command) {
      const prefix = command.input.Prefix ?? '';
      const objects = options?.listItemsByPrefix?.get(prefix) ?? [];
      const start = Number(command.input.ContinuationToken ?? 0);
      const end = start + (options?.pageSize ?? 200);
      return {
        Contents: objects.slice(start, end),
        IsTruncated: end < objects.length,
        NextContinuationToken: end < objects.length ? String(end) : undefined,
      };
    }
    if (command instanceof DeleteObjectCommand) {
      if (command.input.Key === options?.failDeleteKey) throw new Error('Mock delete failure');
      deletedKeys.push(command.input.Key ?? '');
      return {};
    }
    return {};
  }) as typeof s3Client.send;

  return { s3Client, deletedKeys };
}

function makeMockRepository() {
  const referencedKeys = new Set<string>();
  const orgs = new Map<string, { id: string; logo: string | null }>([
    ['11111111-1111-4111-8111-111111111111', { id: '11111111-1111-4111-8111-111111111111', logo: null }],
    ['22222222-2222-4222-8222-222222222222', { id: '22222222-2222-4222-8222-222222222222', logo: null }],
  ]);
  const branches = new Map<string, { id: string; orgId: string; images: string[] }>([
    [
      '33333333-3333-4333-8333-333333333333',
      { id: '33333333-3333-4333-8333-333333333333', orgId: '11111111-1111-4111-8111-111111111111', images: [] },
    ],
  ]);
  const users = new Map<string, { id: string; orgId: string | null; images: string[] }>([
    [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', orgId: '11111111-1111-4111-8111-111111111111', images: [] },
    ],
    [
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', orgId: '22222222-2222-4222-8222-222222222222', images: [] },
    ],
  ]);

  const repo = {
    findOrganisationScope: async (orgId: string) => orgs.get(orgId),
    findBranchScope: async (branchId: string) => branches.get(branchId),
    findUserScope: async (userId: string) => users.get(userId),
    findReferencedKeys: async (keys: string[]) => new Set(keys.filter(key => referencedKeys.has(key))),
    isKeyReferenced: async (key: string) => referencedKeys.has(key),
  } as unknown as StorageRepository;

  return { repo, referencedKeys };
}

function metadataFromFields(fields: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields ?? {})) {
    if (k.startsWith('x-amz-meta-')) {
      result[k.slice('x-amz-meta-'.length)] = v;
    }
  }
  return result;
}

describe('StorageService & stateless S3 image workflows', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.AWS_REGION = 'ap-southeast-2';
    process.env.AWS_S3_BUCKET = 'education-dev-storage-108873815385';
    process.env.AWS_S3_ORGANISATION_PREFIX = 'organisations/';
    process.env.AWS_S3_USER_PREFIX = 'users/';
    process.env.AWS_S3_BRANCH_PREFIX = 'branches/';
    process.env.AWS_S3_UPLOAD_URL_EXPIRY = '300';
    process.env.AWS_S3_DOWNLOAD_URL_EXPIRY = '900';
    process.env.AWS_S3_MAX_FILE_SIZE_BYTES = '5242880';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('validates magic bytes for JPEG, PNG, WebP and rejects SVG/executables', () => {
    assert.equal(detectImageMimeType(JPEG_MAGIC), 'image/jpeg');
    assert.equal(detectImageMimeType(PNG_MAGIC), 'image/png');
    assert.equal(detectImageMimeType(WEBP_MAGIC), 'image/webp');
    assert.equal(detectImageMimeType(SVG_BYTES), null);
    assert.equal(detectImageMimeType(new Uint8Array([0x4d, 0x5a])), null);
  });

  it('validates required S3 env configuration at startup', () => {
    delete process.env.AWS_S3_BUCKET;
    assert.throws(() => loadStorageConfig(), /AWS_S3_BUCKET/);
  });

  it('generates presigned POST upload URLs with signed metadata fields and expected keys', async () => {
    const { s3Client } = makeMockS3();
    const { repo } = makeMockRepository();
    const service = new StorageService(s3Client, repo);

    const orgRes = await service.requestUploadUrl(
      {
        entityType: StorageEntityType.ORGANISATION,
        entityId: '11111111-1111-4111-8111-111111111111',
        fileName: 'logo.png',
        contentType: 'image/png',
        fileSize: 1024,
      },
      { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['org_admin'], orgId: '11111111-1111-4111-8111-111111111111' },
    );
    assert.equal(orgRes.method, 'POST');
    assert.equal(orgRes.expiresIn, 300);
    assert.match(orgRes.key, /^organisations\/11111111-1111-4111-8111-111111111111\/[0-9a-f-]+\.png$/);
    assert.equal(orgRes.fields?.['x-amz-meta-entity-type'], 'organisation');
    assert.equal(orgRes.fields?.['x-amz-meta-uploaded-by'], 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

    const branchRes = await service.requestUploadUrl(
      {
        entityType: StorageEntityType.BRANCH,
        entityId: '33333333-3333-4333-8333-333333333333',
        fileName: 'branch.webp',
        contentType: 'image/webp',
        fileSize: 2048,
      },
      { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['org_admin'], orgId: '11111111-1111-4111-8111-111111111111' },
    );
    assert.match(
      branchRes.key,
      /^branches\/11111111-1111-4111-8111-111111111111\/33333333-3333-4333-8333-333333333333\/[0-9a-f-]+\.webp$/,
    );

    const userRes = await service.requestUploadUrl(
      {
        entityType: StorageEntityType.USER,
        entityId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        fileName: 'avatar.jpg',
        contentType: 'image/jpeg',
        fileSize: 4096,
      },
      { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['student'], orgId: '11111111-1111-4111-8111-111111111111' },
    );
    assert.match(
      userRes.key,
      /^users\/11111111-1111-4111-8111-111111111111\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\/[0-9a-f-]+\.jpg$/,
    );
  });

  it('rejects invalid image MIME types and oversized declarations', async () => {
    const { s3Client } = makeMockS3();
    const { repo } = makeMockRepository();
    const service = new StorageService(s3Client, repo);
    const actor = { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['student'], orgId: '11111111-1111-4111-8111-111111111111' };

    await assert.rejects(
      () =>
        service.requestUploadUrl(
          {
            entityType: StorageEntityType.USER,
            entityId: actor.uid,
            fileName: 'evil.svg',
            contentType: 'image/svg+xml',
            fileSize: 500,
          },
          actor,
        ),
      BadRequestException,
    );

    await assert.rejects(
      () =>
        service.requestUploadUrl(
          {
            entityType: StorageEntityType.USER,
            entityId: actor.uid,
            fileName: 'huge.png',
            contentType: 'image/png',
            fileSize: 6 * 1024 * 1024,
          },
          actor,
        ),
      BadRequestException,
    );
  });

  it('blocks cross-tenant and unauthorised upload and download attempts', async () => {
    const { s3Client } = makeMockS3();
    const { repo } = makeMockRepository();
    const service = new StorageService(s3Client, repo);
    const org1Admin = {
      uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      roles: ['org_admin'],
      orgId: '11111111-1111-4111-8111-111111111111',
    };

    await assert.rejects(
      () =>
        service.requestUploadUrl(
          {
            entityType: StorageEntityType.ORGANISATION,
            entityId: '22222222-2222-4222-8222-222222222222',
            fileName: 'logo.png',
            contentType: 'image/png',
            fileSize: 1024,
          },
          org1Admin,
        ),
      ForbiddenException,
    );

    await assert.rejects(
      () =>
        service.getAuthorizedDownloadUrl(
          'organisations/22222222-2222-4222-8222-222222222222/logo.png',
          org1Admin,
        ),
      ForbiddenException,
    );

    await assert.rejects(
      () =>
        service.requestUploadUrl(
          {
            entityType: StorageEntityType.USER,
            entityId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            fileName: 'avatar.png',
            contentType: 'image/png',
            fileSize: 1024,
          },
          { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['student'], orgId: '11111111-1111-4111-8111-111111111111' },
        ),
      ForbiddenException,
    );
  });

  it('rejects unregistered keys, missing S3 objects, expired uploads, reused keys, and spoofed content', async () => {
    const metadataByKey = new Map<string, Record<string, string>>();
    const { s3Client: missingS3 } = makeMockS3({ missingHead: true });
    const { repo, referencedKeys } = makeMockRepository();
    const missingService = new StorageService(missingS3, repo);

    await assert.rejects(
      () =>
        missingService.verifyUpload({
          objectKey: 'organisations/11111111-1111-4111-8111-111111111111/fake.png',
          entityType: StorageEntityType.ORGANISATION,
          actorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          targetEntityId: '11111111-1111-4111-8111-111111111111',
          targetOrgId: '11111111-1111-4111-8111-111111111111',
        }),
      BadRequestException,
    );

    const { s3Client: validS3 } = makeMockS3({ metadataByKey });
    const validService = new StorageService(validS3, repo);
    const upload = await validService.requestUploadUrl(
      {
        entityType: StorageEntityType.ORGANISATION,
        entityId: '11111111-1111-4111-8111-111111111111',
        fileName: 'logo.png',
        contentType: 'image/png',
        fileSize: 1024,
      },
      { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['org_admin'], orgId: '11111111-1111-4111-8111-111111111111' },
    );
    const meta = metadataFromFields(upload.fields);
    metadataByKey.set(upload.key, meta);

    // Already referenced key cannot be reused
    referencedKeys.add(upload.key);
    await assert.rejects(
      () =>
        validService.verifyUpload({
          objectKey: upload.key,
          entityType: StorageEntityType.ORGANISATION,
          actorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          targetEntityId: '11111111-1111-4111-8111-111111111111',
          targetOrgId: '11111111-1111-4111-8111-111111111111',
        }),
      BadRequestException,
    );
    referencedKeys.delete(upload.key);

    // Expired upload metadata
    meta['expires-at'] = String(Date.now() - 1000);
    await assert.rejects(
      () =>
        validService.verifyUpload({
          objectKey: upload.key,
          entityType: StorageEntityType.ORGANISATION,
          actorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          targetEntityId: '11111111-1111-4111-8111-111111111111',
          targetOrgId: '11111111-1111-4111-8111-111111111111',
        }),
      BadRequestException,
    );

    // Spoofed SVG bytes
    meta['expires-at'] = String(Date.now() + 60_000);
    const { s3Client: spoofedS3, deletedKeys } = makeMockS3({ headerBytes: SVG_BYTES, metadataByKey });
    const spoofedService = new StorageService(spoofedS3, repo);
    await assert.rejects(
      () =>
        spoofedService.verifyUpload({
          objectKey: upload.key,
          entityType: StorageEntityType.ORGANISATION,
          actorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          targetEntityId: '11111111-1111-4111-8111-111111111111',
          targetOrgId: '11111111-1111-4111-8111-111111111111',
        }),
      BadRequestException,
    );
    assert.deepEqual(deletedKeys, [upload.key]);
  });

  it('refreshes presigned download URLs and cleans up abandoned pending uploads', async () => {
    const abandonedKey = 'organisations/pending/u1/abandoned.png';
    const keptKey = 'organisations/pending/u2/kept.png';
    const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const listItemsByPrefix = new Map([
      [
        'organisations/',
        [
          { Key: abandonedKey, LastModified: oldDate },
          { Key: keptKey, LastModified: oldDate },
        ],
      ],
    ]);

    const { s3Client, deletedKeys } = makeMockS3({ listItemsByPrefix });
    const { repo, referencedKeys } = makeMockRepository();
    const service = new StorageService(s3Client, repo);
    const actor = {
      uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      roles: ['org_admin'],
      orgId: '11111111-1111-4111-8111-111111111111',
    };

    const refresh = await service.getAuthorizedDownloadUrl(
      'organisations/11111111-1111-4111-8111-111111111111/logo.png',
      actor,
    );
    assert.equal(refresh.expiresIn, 900);
    assert.match(refresh.downloadUrl, /X-Amz-Signature=/);
    assert.equal(await service.getPresignedDownloadUrl(null), null);

    referencedKeys.add(keptKey);
    const cleaned = await service.cleanupAbandonedUploads();
    assert.equal(cleaned, 1);
    assert.deepEqual(deletedKeys, [abandonedKey]);
  });

  it('scans later gallery pages and counts only successful deletes', async () => {
    const prefix = 'org-pages/';
    const keys = ['saved', 'failed', 'abandoned'].map(name => prefix + 'org/pending/' + name + '.png');
    const objects = keys.map(Key => ({ Key, LastModified: new Date(0) }));
    const { repo, referencedKeys } = makeMockRepository();
    referencedKeys.add(keys[0]);
    const { s3Client, deletedKeys } = makeMockS3({
      listItemsByPrefix: new Map([[prefix, objects]]), pageSize: 1, failDeleteKey: keys[1],
    });
    const service = new StorageService(s3Client, repo);
    assert.equal(await service.cleanupAbandonedUploads(), 1);
    assert.deepEqual(deletedKeys, [keys[2]]);
  });

  it('enforces rate limiting for upload URL generation', async () => {
    const { s3Client } = makeMockS3();
    const { repo } = makeMockRepository();
    const service = new StorageService(s3Client, repo);
    const actor = { uid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['student'], orgId: '11111111-1111-4111-8111-111111111111' };

    for (let i = 0; i < 20; i += 1) {
      await service.requestUploadUrl(
        {
          entityType: StorageEntityType.USER,
          entityId: actor.uid,
          fileName: `avatar-${i}.png`,
          contentType: 'image/png',
          fileSize: 1024,
        },
        actor,
      );
    }

    await assert.rejects(
      () =>
        service.requestUploadUrl(
          {
            entityType: StorageEntityType.USER,
            entityId: actor.uid,
            fileName: 'avatar-21.png',
            contentType: 'image/png',
            fileSize: 1024,
          },
          actor,
        ),
      (err: unknown) => err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('supports entity creation without images and image replacement in OrganisationsService & UsersService', async () => {
    const metadataByKey = new Map<string, Record<string, string>>();
    const { s3Client, deletedKeys } = makeMockS3({ metadataByKey });
    const { repo } = makeMockRepository();
    const storageService = new StorageService(s3Client, repo);
    const actorId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const orgId = '11111111-1111-4111-8111-111111111111';
    const branchId = '33333333-3333-4333-8333-333333333333';

    let storedOrgLogo: string | null = 'organisations/11111111-1111-4111-8111-111111111111/old-logo.png';
    const mockOrgRepo = {
      createOrg: async (data: { name: string; type: number; emailId: string; logo?: string | null }) => ({
        id: orgId,
        name: data.name,
        type: data.type,
        emailId: data.emailId,
        logo: data.logo ?? null,
        status: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findOrgById: async () => ({
        id: orgId,
        name: 'Test Org',
        type: 1,
        emailId: 'org@example.com',
        logo: storedOrgLogo,
        status: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      updateOrg: async (_id: string, data: { logo?: string | null }) => {
        if (data.logo !== undefined) storedOrgLogo = data.logo;
        return {
          id: orgId,
          name: 'Test Org',
          type: 1,
          emailId: 'org@example.com',
          logo: storedOrgLogo,
          status: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      createBranch: async (data: { orgId: string; branchName: string; branchCode: string; type: number; emailId: string; logo?: string | null }) => ({
        id: branchId,
        orgId: data.orgId,
        branchName: data.branchName,
        branchCode: data.branchCode,
        type: data.type,
        emailId: data.emailId,
        logo: data.logo ?? null,
        status: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    };

    const orgService = new OrganisationsService(mockOrgRepo as never, {} as never, storageService);

    const createdOrg = await orgService.createOrg({ name: 'No Logo Org', type: 1, emailId: 'nologo@example.com' }, actorId);
    assert.equal(createdOrg.logo, null);
    assert.equal(createdOrg.logoUrl, null);

    const createdBranch = await orgService.createBranch(
      { orgId, branchName: 'Main', branchCode: 'MAIN', type: 1, emailId: 'main@example.com' },
      actorId,
    );
    assert.equal(createdBranch.logo, null);
    assert.equal(createdBranch.logoUrl, null);

    const nextUpload = await storageService.requestUploadUrl(
      { entityType: StorageEntityType.ORGANISATION, entityId: orgId, fileName: 'new.png', contentType: 'image/png', fileSize: 1024 },
      { uid: actorId, roles: ['org_admin'], orgId },
    );
    metadataByKey.set(nextUpload.key, metadataFromFields(nextUpload.fields));

    const updatedOrg = await orgService.updateOrg(orgId, { logo: nextUpload.key }, actorId);
    assert.equal(updatedOrg.logo, nextUpload.key);
    assert.match(updatedOrg.logoUrl ?? '', /X-Amz-Signature=/);
    assert.deepEqual(deletedKeys, ['organisations/11111111-1111-4111-8111-111111111111/old-logo.png']);

    let storedUserImage: string | null = null;
    const mockUsersRepo = {
      findById: async () => ({
        id: actorId,
        firstName: 'Asha',
        lastName: 'Sharma',
        emailId: 'asha@example.com',
        phoneNumber: '+919876543210',
        orgId,
        profileImage: storedUserImage,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      update: async (_id: string, data: { profileImage?: string | null; phoneNumber?: string }) => {
        if (data.profileImage !== undefined) storedUserImage = data.profileImage;
        return {
          id: actorId,
          firstName: 'Asha',
          lastName: 'Sharma',
          emailId: 'asha@example.com',
          phoneNumber: data.phoneNumber ?? '+919876543210',
          orgId,
          profileImage: storedUserImage,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    };
    const usersService = new UsersService(mockUsersRepo as never, {} as never, storageService);
    const avatarUpload = await storageService.requestUploadUrl(
      { entityType: StorageEntityType.USER, entityId: actorId, fileName: 'me.png', contentType: 'image/png', fileSize: 1024 },
      { uid: actorId, roles: ['student'], orgId },
    );
    metadataByKey.set(avatarUpload.key, metadataFromFields(avatarUpload.fields));

    const updatedProfile = await usersService.updateOwnProfile(actorId, { profileImage: avatarUpload.key });
    assert.equal(updatedProfile.profileImage, avatarUpload.key);
    assert.match(updatedProfile.profileImageUrl ?? '', /X-Amz-Signature=/);
  });

  it('caches published public image URLs to avoid repeated S3 HeadObject calls on reads (BE-05)', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const key = `organisations/${orgId}/logo.png`;
    let headCount = 0;
    const s3Client = {
      send: async (command: { constructor: { name: string } }) => {
        if (command.constructor.name === 'HeadObjectCommand') {
          headCount += 1;
          return {};
        }
        return {};
      },
    } as unknown as S3Client;
    const { repo } = makeMockRepository();
    const service = new StorageService(s3Client, repo);

    const first = await service.publishImageToPublic(key, orgId, 'logo');
    const second = await service.publishImageToPublic(key, orgId, 'logo');
    assert.ok(first);
    assert.equal(first, second);
    assert.equal(headCount, 1);
  });
});
