import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export enum StudyMaterialType {
  QUESTION_PAPER = 1,
  STUDY_MATERIAL = 2,
}

export type StudyMaterialScope = 'all' | 'mine' | 'others';

export class GetStudyMaterialsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by subject UUID' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ enum: [1, 2], description: '1 = question paper, 2 = study material' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2])
  materialType?: StudyMaterialType;

  @ApiPropertyOptional({ enum: ['all', 'mine', 'others'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'mine', 'others'])
  scope: StudyMaterialScope = 'all';

  @ApiPropertyOptional({ description: 'Filter by active status (other teachers only ever show active)' })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  })
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Search by topic' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 10;
}

export class CreateStudyMaterialDto {
  @ApiPropertyOptional({ description: 'Subject UUID' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiProperty({ example: 'Data Structures, Arrays, Stacks' })
  @IsString()
  @IsNotEmpty()
  topic: string;

  @ApiPropertyOptional({ example: 'Lecture notes and solved examples for chapter 1' })
  @IsOptional()
  @IsString()
  detail?: string;

  @ApiProperty({ example: 'https://education-dev-public-108873815385.s3.ap-southeast-2.amazonaws.com/study-materials/...' })
  @IsString()
  @IsNotEmpty()
  materialUrl: string;

  @ApiProperty({ enum: [1, 2], example: 2, description: '1 = question paper, 2 = study material' })
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2])
  materialType: StudyMaterialType;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateStudyMaterialDto {
  @ApiPropertyOptional({ description: 'Subject UUID' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional({ example: 'Data Structures, Arrays, Stacks' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  topic?: string;

  @ApiPropertyOptional({ example: 'Updated lecture notes' })
  @IsOptional()
  @IsString()
  detail?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  materialUrl?: string;

  @ApiPropertyOptional({ enum: [1, 2], description: '1 = question paper, 2 = study material' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2])
  materialType?: StudyMaterialType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class StudyMaterialItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  orgId: string;

  @ApiPropertyOptional({ nullable: true })
  branchId: string | null;

  @ApiProperty()
  classId: string;

  @ApiPropertyOptional({ nullable: true })
  subjectId: string | null;

  @ApiPropertyOptional({ nullable: true })
  detail: string | null;

  @ApiProperty()
  topic: string;

  @ApiProperty()
  teacherUserId: string;

  @ApiPropertyOptional({ nullable: true })
  teacherName: string | null;

  @ApiProperty()
  isOwner: boolean;

  @ApiProperty({ enum: [1, 2] })
  materialType: number;

  @ApiProperty()
  isActive: boolean;

  @ApiPropertyOptional({ nullable: true })
  aiDocumentId: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class GetStudyMaterialAiDocumentsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by subject UUID' })
  @IsOptional()
  @IsUUID()
  subjectId?: string;
}

export class StudyMaterialAiDocumentDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  topic: string;

  @ApiProperty()
  aiDocumentId: string;

  @ApiPropertyOptional({ nullable: true })
  subjectId: string | null;
}

export class ProcessStudyMaterialAiResponseDto {
  @ApiProperty()
  aiDocumentId: string;

  @ApiProperty()
  processingStatus: number;

  @ApiPropertyOptional({ nullable: true })
  jobId: string | null;
}

export class StudyMaterialPageDto {
  @ApiProperty({ type: [StudyMaterialItemDto] })
  items: StudyMaterialItemDto[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  pageSize: number;
}
