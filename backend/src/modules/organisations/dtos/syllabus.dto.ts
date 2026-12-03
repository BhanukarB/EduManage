import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  Matches,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class SyllabusTopicInputDto {
  @ApiPropertyOptional({ description: 'Existing topic UUID when updating' })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'Algebraic Expressions' })
  @IsString()
  @Matches(/\S/, { message: 'Topic must contain non-whitespace text' })
  topic: string;

  @ApiPropertyOptional({ example: 'Linear equations, factorization, and polynomials' })
  @IsOptional()
  @IsString()
  details?: string;
}

export class SetClassSyllabusDto {
  @ApiProperty()
  @IsUUID()
  subjectId: string;

  @ApiProperty()
  @IsUUID()
  academicSessionId: string;

  @ApiProperty({ type: [SyllabusTopicInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SyllabusTopicInputDto)
  topics: SyllabusTopicInputDto[];
}

export class GetClassSyllabusQueryDto {
  @ApiProperty()
  @IsUUID()
  subjectId: string;

  @ApiProperty()
  @IsUUID()
  academicSessionId: string;
}

export class GetTeacherSyllabusQueryDto {
  @ApiProperty()
  @IsUUID()
  subjectId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicSessionId?: string;
}

export class TeacherSyllabusTopicActionDto {
  @ApiProperty()
  @IsUUID()
  subjectId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicSessionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  studyMaterial?: string;
}

export class SyllabusTopicDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  syllabusId: string;

  @ApiProperty()
  topic: string;

  @ApiPropertyOptional({ nullable: true })
  details: string | null;
}

export class ClassSyllabusDto {
  @ApiPropertyOptional({ nullable: true })
  syllabusId: string | null;

  @ApiProperty()
  orgId: string;

  @ApiProperty()
  branchId: string;

  @ApiProperty()
  classId: string;

  @ApiProperty()
  subjectId: string;

  @ApiProperty()
  academicSessionId: string;

  @ApiProperty({ type: [SyllabusTopicDto] })
  topics: SyllabusTopicDto[];
}

export class TeacherSyllabusTopicDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  syllabusId: string;

  @ApiProperty()
  topic: string;

  @ApiPropertyOptional({ nullable: true })
  details: string | null;

  @ApiPropertyOptional({ nullable: true })
  progressId: string | null;

  @ApiPropertyOptional({ nullable: true })
  studyMaterial: string | null;

  @ApiPropertyOptional({ nullable: true })
  startedOn: string | null;

  @ApiPropertyOptional({ nullable: true })
  coveredOn: string | null;

  @ApiPropertyOptional({ nullable: true })
  teacherUserId: string | null;
}

export class TeacherSyllabusDto {
  @ApiPropertyOptional({ nullable: true })
  syllabusId: string | null;

  @ApiProperty()
  classId: string;

  @ApiProperty()
  subjectId: string;

  @ApiProperty()
  academicSessionId: string;

  @ApiProperty({ type: [TeacherSyllabusTopicDto] })
  topics: TeacherSyllabusTopicDto[];
}
