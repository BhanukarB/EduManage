import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type {
  AnswerReleaseMode,
  AssessmentStatus,
  AttemptStatus,
  DeliveryMode,
  QuestionSourceType,
  SnapshotOption,
} from '../assessment.constants';

export class AssessmentQuestionSelectionDto {
  @ApiProperty({ enum: ['ai', 'bank'] })
  @IsIn(['ai', 'bank'])
  sourceType!: QuestionSourceType;

  @ApiProperty()
  @IsUUID()
  questionId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  sourceUpdatedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.25)
  @Max(1000)
  marks?: number;
}

export class AssessmentTargetInputDto {
  @ApiPropertyOptional()
  @ValidateIf((o: AssessmentTargetInputDto) => !o.batchId)
  @IsUUID()
  sectionId?: string;

  @ApiPropertyOptional()
  @ValidateIf((o: AssessmentTargetInputDto) => !o.sectionId)
  @IsUUID()
  batchId?: string;
}

export class CreateAssessmentDto {
  @ApiProperty()
  @IsString()
  @MaxLength(200)
  assessmentName!: string;

  @ApiPropertyOptional({ enum: ['practice', 'assignment', 'test'] })
  @IsOptional()
  @IsIn(['practice', 'assignment', 'test'])
  deliveryMode?: DeliveryMode;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  passingMarks?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  startTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  endTime?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  maxAttempts?: number;

  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty()
  @IsUUID()
  classId!: string;

  @ApiProperty()
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicSessionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: ['hidden', 'immediate', 'manual'] })
  @IsOptional()
  @IsIn(['hidden', 'immediate', 'manual'])
  answerReleaseMode?: AnswerReleaseMode;

  @ApiProperty({ type: [AssessmentQuestionSelectionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AssessmentQuestionSelectionDto)
  questions!: AssessmentQuestionSelectionDto[];

  @ApiPropertyOptional({ type: [AssessmentTargetInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AssessmentTargetInputDto)
  targets?: AssessmentTargetInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}

export class UpdateAssessmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  assessmentName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: ['hidden', 'immediate', 'manual'] })
  @IsOptional()
  @IsIn(['hidden', 'immediate', 'manual'])
  answerReleaseMode?: AnswerReleaseMode;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  passingMarks?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  startTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  endTime?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  maxAttempts?: number;

  @ApiPropertyOptional({ type: [AssessmentQuestionSelectionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AssessmentQuestionSelectionDto)
  questions?: AssessmentQuestionSelectionDto[];
}

export class PublishAssessmentDto {
  @ApiProperty({ type: [AssessmentTargetInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AssessmentTargetInputDto)
  targets!: AssessmentTargetInputDto[];

  @ApiPropertyOptional({ enum: ['hidden', 'immediate', 'manual'] })
  @IsOptional()
  @IsIn(['hidden', 'immediate', 'manual'])
  answerReleaseMode?: AnswerReleaseMode;
}

class AssessmentCategoryQueryDto {
  @ApiPropertyOptional({ enum: ['practice', 'assessments'] })
  @IsOptional()
  @IsIn(['practice', 'assessments'])
  category?: 'practice' | 'assessments';
}

export class ListAssessmentsQueryDto extends AssessmentCategoryQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicSessionId?: string;

  @ApiPropertyOptional({ enum: ['sections', 'batches'] })
  @IsOptional()
  @IsIn(['sections', 'batches'])
  groupType?: 'sections' | 'batches';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  groupId?: string;

  @ApiPropertyOptional({ enum: ['practice', 'assignment', 'test'] })
  @IsOptional()
  @IsIn(['practice', 'assignment', 'test'])
  deliveryMode?: DeliveryMode;

  @ApiPropertyOptional({ enum: ['draft', 'published', 'closed', 'archived'] })
  @IsOptional()
  @IsIn(['draft', 'published', 'closed', 'archived'])
  status?: AssessmentStatus;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

export class ListEligibleTargetsQueryDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty()
  @IsUUID()
  classId!: string;

  @ApiProperty()
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  academicSessionId?: string;
}

export class ListStudentAssessmentsQueryDto extends AssessmentCategoryQueryDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty({ enum: ['sections', 'batches'] })
  @IsIn(['sections', 'batches'])
  groupType!: 'sections' | 'batches';

  @ApiProperty()
  @IsUUID()
  groupId!: string;

  @ApiProperty()
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

export interface EligibleTargetOptionDto {
  groupType: 'sections' | 'batches';
  groupId: string;
  groupName: string;
  academicSessionId: string;
}

export interface AssessmentTargetViewDto {
  id: string;
  groupType: 'sections' | 'batches';
  groupId: string;
  groupName: string;
  status: string;
  assignedAt: string;
}

export interface TeacherAssessmentListItemDto {
  id: string;
  internalId: string;
  assessmentName: string;
  description: string | null;
  deliveryMode: DeliveryMode;
  status: AssessmentStatus;
  answerReleaseMode: AnswerReleaseMode;
  answersReleased: boolean;
  branchId: string;
  classId: string;
  subjectId: string;
  academicSessionId: string;
  questionCount: number;
  totalMarks: number | null;
  passingMarks: number | null;
  durationMinutes: number | null;
  startTime: string | null;
  endTime: string | null;
  maxAttempts: number;
  targets: AssessmentTargetViewDto[];
  createdBy: string;
  createdByName: string | null;
  publishedAt: string | null;
  resultsReleasedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherAssessmentQuestionDto {
  id: string;
  sourceType: QuestionSourceType;
  questionId: string;
  sequenceNumber: number;
  questionType: string;
  questionText: string;
  options: SnapshotOption[] | null;
  correctOptionIds: string[];
  correctAnswer: string;
  explanation: string | null;
  sourceUpdatedAt: string | null;
  marks: number | null;
}

export interface TeacherAssessmentDetailDto extends TeacherAssessmentListItemDto {
  questions: TeacherAssessmentQuestionDto[];
}

export interface TeacherAssessmentPageDto {
  items: TeacherAssessmentListItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StudentAttemptSummaryDto {
  id: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  expiresAt: string | null;
  submittedAt: string | null;
  obtainedMarks: number | null;
  totalMarksSnapshot: number;
  resultsReleased: boolean;
}

export interface StudentAssessmentListItemDto {
  id: string;
  assessmentName: string;
  description: string | null;
  deliveryMode: DeliveryMode;
  questionCount: number;
  totalMarks: number | null;
  passingMarks: number | null;
  durationMinutes: number | null;
  startTime: string | null;
  endTime: string | null;
  maxAttempts: number;
  teacherName: string | null;
  publishedAt: string | null;
  answersReleased: boolean;
  attemptCount?: number;
  latestAttempt?: StudentAttemptSummaryDto | null;
}

export interface StudentAssessmentPageDto {
  items: StudentAssessmentListItemDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StudentPracticeQuestionDto {
  id: string;
  sequenceNumber: number;
  questionType: string;
  questionText: string;
  options: SnapshotOption[] | null;
  marks: number | null;
  correctOptionIds?: string[];
  correctAnswer?: string;
  explanation?: string | null;
}

export interface StudentAssessmentDetailDto extends StudentAssessmentListItemDto {
  subjectId: string;
  classId: string;
  branchId: string;
  questions: StudentPracticeQuestionDto[];
}

export class CreateBankQuestionDto {
  @ApiProperty()
  @IsUUID()
  subjectId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(4000)
  questionText!: string;

  @ApiProperty({
    enum: [
      'mcq',
      'multiple-select',
      'short-answer',
      'true-false',
      'numerical',
      'long-answer',
      'fill-in-the-blanks',
      'diagram-based',
    ],
  })
  @IsIn([
    'mcq',
    'multiple-select',
    'short-answer',
    'true-false',
    'numerical',
    'long-answer',
    'fill-in-the-blanks',
    'diagram-based',
  ])
  questionType!: string;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  difficultyLevel?: number = 2;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.25)
  @Max(1000)
  defaultMarks?: number = 1;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(12)
  options?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(12)
  correctOptions?: string[];

  @ApiProperty()
  @IsString()
  @MaxLength(4000)
  correctAnswer!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  explanation?: string;
}

export class UpdateBankQuestionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  questionText?: string;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  difficultyLevel?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.25)
  @Max(1000)
  defaultMarks?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(12)
  options?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(12)
  correctOptions?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  correctAnswer?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  explanation?: string;
}

export class ListBankQuestionsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  classId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}

export interface BankQuestionDto {
  id: string;
  orgId: string;
  branchId: string | null;
  classId: string | null;
  subjectId: string;
  questionText: string;
  questionType: string;
  difficultyLevel: number;
  defaultMarks: number;
  options: string[] | null;
  correctOptions: string[];
  correctAnswer: string;
  explanation: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankQuestionPageDto {
  items: BankQuestionDto[];
  total: number;
  page: number;
  pageSize: number;
}

export class AttemptAnswerItemDto {
  @ApiProperty()
  @IsUUID()
  assessmentQuestionId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(12)
  selectedOptions?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  answerText?: string;
}

export class SaveAttemptAnswersDto {
  @ApiProperty({ type: [AttemptAnswerItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AttemptAnswerItemDto)
  answers!: AttemptAnswerItemDto[];
}

export interface SavedAttemptAnswerDto {
  assessmentQuestionId: string;
  selectedOptions: string[] | null;
  answerText: string | null;
  answeredAt: string;
}

export interface AttemptStartResponseDto {
  attemptId: string;
  assessmentId: string;
  assessmentName: string;
  deliveryMode: DeliveryMode;
  attemptNumber: number;
  status: AttemptStatus;
  serverTime: string;
  startedAt: string;
  expiresAt: string | null;
  durationMinutes: number | null;
  totalMarks: number;
  passingMarks: number | null;
  questions: StudentPracticeQuestionDto[];
  savedAnswers: SavedAttemptAnswerDto[];
}

export interface AttemptResultQuestionDto extends StudentPracticeQuestionDto {
  selectedOptions: string[] | null;
  answerText: string | null;
  isCorrect: boolean | null;
  marksAwarded: number | null;
  teacherFeedback: string | null;
}

export interface AttemptResultResponseDto {
  attemptId: string;
  assessmentId: string;
  assessmentName: string;
  deliveryMode: DeliveryMode;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  resultsReleased: boolean;
  totalMarksSnapshot: number;
  passingMarks: number | null;
  obtainedMarks: number | null;
  pendingManualGrading: boolean;
  questions?: AttemptResultQuestionDto[];
}

export interface TeacherAttemptSummaryDto {
  attemptId: string;
  studentUserId: string;
  studentName: string | null;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  expiresAt: string | null;
  submittedAt: string | null;
  obtainedMarks: number | null;
  totalMarksSnapshot: number;
}

export class GradeAttemptItemDto {
  @ApiProperty()
  @IsUUID()
  assessmentQuestionId!: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000)
  marksAwarded!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isCorrect?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  teacherFeedback?: string;
}

export class GradeAttemptDto {
  @ApiProperty({ type: [GradeAttemptItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GradeAttemptItemDto)
  grades!: GradeAttemptItemDto[];
}

export interface TeacherAttemptDetailDto extends TeacherAttemptSummaryDto {
  assessmentId: string;
  assessmentName: string;
  questions: AttemptResultQuestionDto[];
}

export interface AssessmentReportQuestionDto {
  assessmentQuestionId: string;
  sequenceNumber: number;
  questionText: string;
  questionType: string;
  maxMarks: number;
  answeredCount: number;
  correctCount: number;
  averageAwarded: number | null;
}

export interface AssessmentReportDto {
  assessmentId: string;
  assessmentName: string;
  totalMarks: number | null;
  passingMarks: number | null;
  totalAttempts: number;
  inProgressCount: number;
  pendingManualCount: number;
  gradedCount: number;
  averageMarks: number | null;
  highestMarks: number | null;
  lowestMarks: number | null;
  passCount: number;
  passRate: number | null;
  questions: AssessmentReportQuestionDto[];
}
