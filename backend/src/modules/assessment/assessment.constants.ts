export type DeliveryMode = 'practice' | 'assignment' | 'test';
export type AnswerReleaseMode = 'hidden' | 'immediate' | 'manual';
export type AssessmentStatus = 'draft' | 'published' | 'closed' | 'archived';
export type QuestionSourceType = 'ai' | 'bank';
export type AttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'graded';

export enum AssessmentStatusCode {
  DRAFT = 0,
  PUBLISHED = 1,
  CLOSED = 2,
  ARCHIVED = 3,
}

export const ASSESSMENT_STATUS_TO_CODE: Record<AssessmentStatus, AssessmentStatusCode> = {
  draft: AssessmentStatusCode.DRAFT,
  published: AssessmentStatusCode.PUBLISHED,
  closed: AssessmentStatusCode.CLOSED,
  archived: AssessmentStatusCode.ARCHIVED,
};

export const CODE_TO_ASSESSMENT_STATUS: Record<number, AssessmentStatus> = {
  [AssessmentStatusCode.DRAFT]: 'draft',
  [AssessmentStatusCode.PUBLISHED]: 'published',
  [AssessmentStatusCode.CLOSED]: 'closed',
  [AssessmentStatusCode.ARCHIVED]: 'archived',
};

export enum AssessmentTargetStatusCode {
  INACTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

export const CODE_TO_TARGET_STATUS: Record<number, string> = {
  [AssessmentTargetStatusCode.INACTIVE]: 'inactive',
  [AssessmentTargetStatusCode.ACTIVE]: 'active',
  [AssessmentTargetStatusCode.DELETED]: 'deleted',
};

export enum AttemptStatusCode {
  IN_PROGRESS = 0,
  SUBMITTED = 1,
  AUTO_SUBMITTED = 2,
  GRADED = 3,
}

export const CODE_TO_ATTEMPT_STATUS: Record<number, AttemptStatus> = {
  [AttemptStatusCode.IN_PROGRESS]: 'in_progress',
  [AttemptStatusCode.SUBMITTED]: 'submitted',
  [AttemptStatusCode.AUTO_SUBMITTED]: 'auto_submitted',
  [AttemptStatusCode.GRADED]: 'graded',
};

export const DETERMINISTIC_QUESTION_TYPES = new Set<number>([
  1, // MCQ
  2, // MULTIPLE_SELECT
  4, // TRUE_FALSE
  5, // NUMERICAL
]);

export enum AssessmentTypeCode {
  ANNUAL_EXAM = 1,
  ASSIGNMENT = 2,
  CHAPTER_TEST = 3,
  MOCK_TEST = 4,
  HOMEWORK = 5,
  PRACTICE_SET = 6,
}

export enum AssessmentQuestionTypeCode {
  MCQ = 1,
  MULTIPLE_SELECT = 2,
  SHORT_ANSWER = 3,
  TRUE_FALSE = 4,
  NUMERICAL = 5,
  LONG_ANSWER = 6,
  FILL_IN_THE_BLANKS = 7,
  DIAGRAM_BASED = 8,
}

export const AI_QUESTION_TYPE_MAP: Record<string, AssessmentQuestionTypeCode> = {
  mcq: AssessmentQuestionTypeCode.MCQ,
  'multiple-select': AssessmentQuestionTypeCode.MULTIPLE_SELECT,
  'short-answer': AssessmentQuestionTypeCode.SHORT_ANSWER,
  'true-false': AssessmentQuestionTypeCode.TRUE_FALSE,
  numerical: AssessmentQuestionTypeCode.NUMERICAL,
  'long-answer': AssessmentQuestionTypeCode.LONG_ANSWER,
  'fill-in-the-blanks': AssessmentQuestionTypeCode.FILL_IN_THE_BLANKS,
  'diagram-based': AssessmentQuestionTypeCode.DIAGRAM_BASED,
};

export const QUESTION_TYPE_CODE_TO_LABEL: Record<number, string> = {
  [AssessmentQuestionTypeCode.MCQ]: 'mcq',
  [AssessmentQuestionTypeCode.MULTIPLE_SELECT]: 'multiple-select',
  [AssessmentQuestionTypeCode.SHORT_ANSWER]: 'short-answer',
  [AssessmentQuestionTypeCode.TRUE_FALSE]: 'true-false',
  [AssessmentQuestionTypeCode.NUMERICAL]: 'numerical',
  [AssessmentQuestionTypeCode.LONG_ANSWER]: 'long-answer',
  [AssessmentQuestionTypeCode.FILL_IN_THE_BLANKS]: 'fill-in-the-blanks',
  [AssessmentQuestionTypeCode.DIAGRAM_BASED]: 'diagram-based',
};

export interface SnapshotOption {
  id: string;
  text: string;
}

export interface CorrectAnswerSnapshot {
  correctOptionIds?: string[];
  answerText: string;
}

export interface ResolvedAiQuestion {
  id: string;
  question: string;
  questionType: string;
  options: string[] | null;
  answer: string;
  correctOptions: string[];
  explanation: string | null;
  updatedAt: string;
  verificationStatus: number;
}

export interface NormalizedQuestionSnapshot {
  sourceType: QuestionSourceType;
  questionId: string;
  questionTextSnapshot: string;
  questionType: AssessmentQuestionTypeCode;
  optionsSnapshot: SnapshotOption[] | null;
  correctAnswerSnapshot: CorrectAnswerSnapshot;
  explanationSnapshot: string | null;
  sourceUpdatedAt: string;
  sequenceNumber: number;
  marks: number | null;
}

export interface AssessmentActor {
  uid: string;
  orgId: string;
  branchId: string | null;
  role: string;
}

export interface AuthenticatedAssessmentRequest {
  user?: {
    uid?: string;
    orgId?: string | null;
    branchId?: string | null;
    roles?: string[];
  };
  headers: Record<string, string | string[] | undefined>;
}

