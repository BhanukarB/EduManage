import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { StorageEntityType } from '../enums/storage.enum';

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ALLOWED_STUDY_MATERIAL_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export class CreateUploadUrlDto {
  @ApiProperty({ enum: StorageEntityType, example: StorageEntityType.ORGANISATION })
  @IsEnum(StorageEntityType)
  entityType: StorageEntityType;

  @ApiPropertyOptional({ description: 'Existing entity UUID; omit when creating a new entity.' })
  @IsOptional()
  @IsUUID()
  entityId?: string;

  @ApiProperty({ example: 'logo.png' })
  @IsString()
  @IsNotEmpty()
  fileName: string;

  @ApiProperty({ enum: ALLOWED_IMAGE_MIME_TYPES, example: 'image/png' })
  @IsString()
  @IsNotEmpty()
  contentType: string;

  @ApiProperty({ example: 102400 })
  @IsInt()
  @Min(1)
  @Max(DEFAULT_MAX_FILE_SIZE_BYTES)
  fileSize: number;
}

export class UploadUrlResponseDto {
  @ApiProperty()
  uploadUrl: string;

  @ApiProperty()
  key: string;

  @ApiProperty({ example: 'POST' })
  method: 'POST' | 'PUT';

  @ApiPropertyOptional({ type: Object })
  fields?: Record<string, string>;

  @ApiPropertyOptional({ type: Object })
  headers?: Record<string, string>;

  @ApiProperty({ example: 300 })
  expiresIn: number;

  @ApiProperty()
  uploadId: string;

  @ApiPropertyOptional({ description: 'Permanent public URL for public entity uploads (e.g. org_page).' })
  publicUrl?: string;
}

export class DownloadUrlResponseDto {
  @ApiProperty()
  key: string;

  @ApiProperty()
  downloadUrl: string;

  @ApiProperty({ example: 900 })
  expiresIn: number;
}
