import { z } from 'zod';

export const ids = z
  .array(z.uuid())
  .max(20)
  .refine((v) => new Set(v).size === v.length)
  .default([]);

export const difficultySchema = z
  .string()
  .trim()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(['easy', 'medium', 'hard']));
export type DifficultyLevel = z.infer<typeof difficultySchema>;

export const gradeLevelSchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .transform((v) =>
    v
      .toLowerCase()
      .replace(/^grade\s+/i, '')
      .replace(/\s+/g, '-'),
  );

export const languageSchema = z
  .string()
  .trim()
  .min(2)
  .max(20)
  .transform((v) => v.toLowerCase());

export const questionType = z.enum([
  'mcq',
  'multiple-select',
  'true-false',
  'fill-in-the-blanks',
  'short-answer',
  'long-answer',
  'numerical',
  'diagram-based',
]);
export type QuestionTypeName = z.infer<typeof questionType>;

export const QUESTION_TYPE_TO_CODE: Record<QuestionTypeName, number> = {
  mcq: 1,
  'multiple-select': 2,
  'true-false': 3,
  'fill-in-the-blanks': 4,
  'short-answer': 5,
  'long-answer': 6,
  numerical: 7,
  'diagram-based': 8,
};

export const CODE_TO_QUESTION_TYPE: Record<number, QuestionTypeName> = {
  1: 'mcq',
  2: 'multiple-select',
  3: 'true-false',
  4: 'fill-in-the-blanks',
  5: 'short-answer',
  6: 'long-answer',
  7: 'numerical',
  8: 'diagram-based',
};

export function questionTypeToCode(type: QuestionTypeName): number {
  return QUESTION_TYPE_TO_CODE[type];
}

export function formatQuestionRow<T extends { question_type: number | string }>(
  row: T,
): Omit<T, 'question_type'> & { question_type: string } {
  const mapped =
    typeof row.question_type === 'number'
      ? (CODE_TO_QUESTION_TYPE[row.question_type] ?? String(row.question_type))
      : row.question_type;
  return { ...row, question_type: mapped };
}

export const generation = z
  .strictObject({
    documentIds: ids,
    topicIds: ids,
    questionType,
    difficulty: difficultySchema,
    gradeLevel: gradeLevelSchema,
    language: languageSchema,
    count: z.number().int().min(1).max(100),
    idempotencyKey: z.string().max(128).min(1).optional(),
  })
  .refine(
    (v) => v.documentIds.length + v.topicIds.length > 0,
    'Choose documents or topics',
  );

export type Generation = z.infer<typeof generation>;

export const jobKinds = z.enum([
  'document-ingestion',
  'embedding-generation',
  'topic-extraction',
  'question-generation',
]);

export interface Job {
  idempotency_key: string;
  id: string;
  organisation_id: string;
  requested_by: string;
  document_id: string | null;
  job_type: z.infer<typeof jobKinds>;
  status: number;
  configuration: Record<string, unknown>;
  retry_count: number;
  estimated_usd?: number;
  input_tokens?: number | string | null;
  output_tokens?: number | string | null;
  model_id?: string | null;
  result?: Record<string, unknown> | null;
}

export interface Document {
  id: string;
  s3_key: string;
  mime_type?: string;
  file_name?: string;
  file_size: string;
  page_count: number | null;
  processing_status: number;
  metadata: Record<string, unknown>;
}

export type ClaimResult =
  | { status: 'finished' | 'failed' | 'busy' }
  | { status: 'claimed'; job: Job; document: Document; lease: string };

export interface Chunk {
  id: string;
  document_id: string;
  page_number: number;
  content: string;
  chunk_type: string;
  metadata: { imageKey?: string };
}

export interface Question {
  created_at?: Date;
  updated_at: Date;
  content_hash: string;
  id: string;
  question: string;
  answer: string;
  explanation: string | null;
  options: string[] | null;
  organisation_id: string | null;
  verification_status: number;
  question_type: number | string;
  language: string;
  difficulty: string;
  grade_level: string;
  visibility?: string;
  origin?: string;
  metadata?: Record<string, unknown> | null;
}

export interface QuestionTopicRef {
  id: string;
  name: string;
}

export interface QuestionSourceRef {
  documentId: string;
  documentName: string;
  chunkId: string;
  pageNumber: number;
}

export interface QuestionDto {
  id: string;
  question: string;
  options: string[] | null;
  question_type: string;
  language: string;
  difficulty: string;
  grade_level: string;
  verification_status: number;
  visibility?: string;
  created_at?: Date;
  updated_at: Date;
  answer?: string;
  explanation?: string | null;
  correctOptions?: string[];
  topics: QuestionTopicRef[];
  sources: QuestionSourceRef[];
}

export const questionFields = [
  'id',
  'question',
  'answer',
  'explanation',
  'options',
  'question_type',
  'language',
  'difficulty',
  'grade_level',
  'verification_status',
  'visibility',
];
