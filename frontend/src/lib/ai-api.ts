import { api, readApi } from "@/lib/api";

export type AiPermission = "ai_read" | "ai_manage" | "ai_verify" | "ai_chat";

export interface AiActorContext {
  userId: string;
  organisationId: string | null;
  branchId: string | null;
  role: string;
  permissions: string[];
}

export type QuestionTypeName =
  | "mcq"
  | "multiple-select"
  | "true-false"
  | "fill-in-the-blanks"
  | "short-answer"
  | "long-answer"
  | "numerical"
  | "diagram-based";

export type DifficultyLevel = "easy" | "medium" | "hard";

export const QUESTION_TYPE_OPTIONS: { value: QuestionTypeName; label: string }[] = [
  { value: "mcq", label: "Multiple choice (MCQ)" },
  { value: "multiple-select", label: "Multiple select" },
  { value: "true-false", label: "True / False" },
  { value: "fill-in-the-blanks", label: "Fill in the blanks" },
  { value: "short-answer", label: "Short answer" },
  { value: "long-answer", label: "Long answer" },
  { value: "numerical", label: "Numerical" },
  { value: "diagram-based", label: "Diagram based" },
];

export const DIFFICULTY_OPTIONS: { value: DifficultyLevel; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

export const AI_SUPPORTED_MIME_TYPES = new Set<string>([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/tiff",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
]);

export interface AiTopic {
  id: string;
  name: string;
  parent_id?: string | null;
  aliases?: string[];
  description?: string | null;
}

export interface AiDocumentSummary {
  id: string;
  file_size: string;
  page_count: number | null;
  processing_status: number;
  file_name: string | null;
}

export type IngestionStage =
  | "queued"
  | "downloading"
  | "extracting"
  | "transcribing"
  | "embedding"
  | "persisting"
  | "topics"
  | "completed"
  | "failed";

export interface IngestionProgress {
  stage: IngestionStage;
  totalPages: number | null;
  processedPages: number;
  generatedChunks: number;
}

export interface AiDocumentStatusResponse {
  id: string;
  fileName: string | null;
  processingStatus: number;
  pageCount: number | null;
  metadata: Record<string, unknown>;
  progress?: IngestionProgress;
  topics: { id: string; name: string }[];
  totalQuestions: number;
  verifiedQuestions: number;
  unverifiedQuestions: number;
  generationAvailable: boolean;
}

export interface AiDocumentDetailResponse {
  id: string;
  fileName: string | null;
  processingStatus: number;
  pageCount: number | null;
  metadata: Record<string, unknown>;
  url?: string;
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
  answer?: string;
  explanation?: string | null;
  options: string[] | null;
  correctOptions?: string[];
  question_type: string;
  difficulty: string;
  grade_level: string;
  language: string;
  verification_status: number;
  visibility?: string;
  created_at?: string;
  updated_at: string;
  topics: QuestionTopicRef[];
  sources: QuestionSourceRef[];
}

export interface GenerateQuestionsPayload {
  documentIds: string[];
  topicIds: string[];
  questionType: QuestionTypeName;
  difficulty: DifficultyLevel;
  gradeLevel: string;
  language: string;
  count: number;
  idempotencyKey: string;
}

export type GenerateQuestionsResponse =
  | { questions: QuestionDto[] }
  | { jobId: string };

export interface AiJobResult {
  requestedCount?: number | null;
  reusedCount?: number | null;
  generatedCount?: number | null;
  totalAvailable?: number | null;
  questionIds?: string[];
  partialCompletionReason?: string | null;
}

export interface AiJobDto {
  id: string;
  document_id: string | null;
  job_type: "document-ingestion" | "embedding-generation" | "topic-extraction" | "question-generation";
  status: number;
  result?: AiJobResult | null;
  retry_count: number;
  max_attempts?: number;
  error_message?: string | null;
  completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface QuestionListQuery {
  documentId?: string;
  documentIds?: string[];
  topicId?: string;
  questionType?: QuestionTypeName;
  difficulty?: DifficultyLevel;
  gradeLevel?: string;
  language?: string;
  verificationStatus?: 0 | 1 | 2;
  keyword?: string;
  limit: number;
  offset: number;
}

export interface QuestionListResult {
  questions: QuestionDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface EditQuestionPayload {
  question?: string;
  answer?: string;
  explanation?: string;
  options?: string[];
  correctOptions?: string[];
  difficulty?: DifficultyLevel;
}

export interface EditQuestionResult {
  id: string;
  copied?: boolean;
}

export class AiApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AiApiError";
    this.status = status;
  }
}

function buildContextHeaders(): Headers {
  const headers = new Headers();
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const entries: [string, string | null][] = [
      ["x-active-role-id", params.get("role")],
      ["x-active-org-id", params.get("org")],
      ["x-active-branch-id", params.get("branch")],
    ];
    for (const [key, value] of entries) {
      if (value) headers.set(key, value);
    }
  }
  return headers;
}

function mapHttpErrorMessage(status: number, serverMessage?: string): string {
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return serverMessage || "You do not have permission to perform this AI action.";
  if (status === 404) return serverMessage || "The requested AI resource was not found.";
  if (status === 409) return serverMessage || "This change conflicts with an existing question or job state.";
  if (status === 422) return serverMessage || "The submitted data could not be validated.";
  if (status === 429) return serverMessage || "AI usage limit or rate limit reached. Please try again later.";
  if (status >= 500) return serverMessage || "The AI service is temporarily unavailable. Please try again.";
  return serverMessage || "The AI request could not be completed.";
}

function parseErrorMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  if ("message" in body) {
    const raw = (body as { message: unknown }).message;
    if (typeof raw === "string") return raw;
    if (Array.isArray(raw)) {
      const parts = raw.filter((item): item is string => typeof item === "string");
      if (parts.length > 0) return parts.join(", ");
    }
  }
  return undefined;
}

async function aiRequest<T>(
  path: string,
  init?: RequestInit & { signal?: AbortSignal },
): Promise<{ data: T; headers: Headers; status: number }> {
  const headers = buildContextHeaders();
  if (init?.headers) {
    const incoming = new Headers(init.headers);
    incoming.forEach((value, key) => headers.set(key, value));
  }
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await fetch(`/api/backend/${path.replace(/^\/+/, "")}`, {
    ...init,
    cache: "no-store",
    headers,
  });

  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    throw new AiApiError(response.status, mapHttpErrorMessage(response.status, parseErrorMessage(body)));
  }

  return { data: body as T, headers: response.headers, status: response.status };
}

export async function fetchAiActorContext(): Promise<AiActorContext> {
  return readApi<AiActorContext>("rbac/ai-context", 15_000);
}

export async function listAiDocuments(limit = 100, offset = 0): Promise<AiDocumentSummary[]> {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  return api<AiDocumentSummary[]>(`ai/documents?${query}`);
}

export async function getAiDocumentStatus(documentId: string): Promise<AiDocumentStatusResponse> {
  return api<AiDocumentStatusResponse>(`ai/documents/${documentId}/status`);
}

export async function getAiDocumentStatuses(
  documentIds: string[],
): Promise<Record<string, AiDocumentStatusResponse>> {
  const uniqueIds = Array.from(new Set(documentIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};
  const res = await api<{ statuses: Record<string, AiDocumentStatusResponse> }>(
    "ai/documents/status",
    { method: "POST", body: JSON.stringify({ documentIds: uniqueIds }) },
  );
  return res.statuses ?? {};
}

export async function getAiDocumentDetail(documentId: string): Promise<AiDocumentDetailResponse> {
  return api<AiDocumentDetailResponse>(`ai/documents/${documentId}`);
}

export async function listAiTopics(options: {
  documentId?: string;
  limit?: number;
  offset?: number;
}): Promise<AiTopic[]> {
  const query = new URLSearchParams({
    limit: String(options.limit ?? 100),
    offset: String(options.offset ?? 0),
  });
  if (options.documentId) query.set("documentId", options.documentId);
  return api<AiTopic[]>(`ai/topics?${query}`);
}

export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function uploadDocumentToAi(file: File): Promise<{
  documentId: string;
  jobId: string | null;
  processingStatus: number;
}> {
  const mimeType = file.type || "application/pdf";
  const uploadInfo = await aiRequest<{
    uploadId: string;
    url: string;
    headers: Record<string, string>;
  }>("ai/documents/upload-url", {
    method: "POST",
    body: JSON.stringify({ size: file.size, mimeType }),
  });

  const putResponse = await fetch(uploadInfo.data.url, {
    method: "PUT",
    headers: uploadInfo.data.headers,
    body: file,
  });
  if (!putResponse.ok) {
    throw new AiApiError(putResponse.status, `AI storage upload failed with status ${putResponse.status}.`);
  }

  const sha256 = await computeFileSha256(file);
  const completed = await aiRequest<{
    documentId: string;
    jobId: string | null;
    processingStatus: number;
  }>("ai/documents/complete-upload", {
    method: "POST",
    body: JSON.stringify({
      uploadId: uploadInfo.data.uploadId,
      fileName: file.name,
      mimeType,
      sha256,
    }),
  });
  return completed.data;
}

export async function generateAiQuestions(
  payload: GenerateQuestionsPayload,
): Promise<GenerateQuestionsResponse> {
  const { data } = await aiRequest<GenerateQuestionsResponse>("ai/questions/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function getAiJob(jobId: string): Promise<AiJobDto> {
  const { data } = await aiRequest<AiJobDto>(`ai/jobs/${jobId}`);
  return data;
}

export async function retryAiJob(jobId: string): Promise<{ jobId: string }> {
  const { data } = await aiRequest<{ jobId: string }>(`ai/jobs/${jobId}/retry`, {
    method: "POST",
  });
  return data;
}

export interface ProcessStudyMaterialAiResponse {
  aiDocumentId: string;
  processingStatus: number;
  jobId: string | null;
}

export interface StudyMaterialAiDocumentMapping {
  id: string;
  topic: string;
  aiDocumentId: string;
  subjectId: string | null;
}

export async function processStudyMaterialAi(
  branchId: string,
  classId: string,
  materialId: string,
): Promise<ProcessStudyMaterialAiResponse> {
  return api<ProcessStudyMaterialAiResponse>(
    `organisations/branches/${branchId}/classes/${classId}/study-materials/${materialId}/process-ai`,
    { method: "POST" },
  );
}

export async function listClassStudyMaterialAiDocuments(
  branchId: string,
  classId: string,
  subjectId?: string | null,
): Promise<StudyMaterialAiDocumentMapping[]> {
  const query = new URLSearchParams();
  if (subjectId) query.set("subjectId", subjectId);
  const qs = query.toString();
  return api<StudyMaterialAiDocumentMapping[]>(
    `organisations/branches/${branchId}/classes/${classId}/study-materials/ai-documents${qs ? `?${qs}` : ""}`,
  );
}

export async function listAiQuestions(
  query: QuestionListQuery,
  signal?: AbortSignal,
): Promise<QuestionListResult> {
  const params = new URLSearchParams({
    limit: String(query.limit),
    offset: String(query.offset),
  });
  if (query.documentId) params.set("documentId", query.documentId);
  if (query.documentIds && query.documentIds.length > 0) {
    params.set("documentIds", query.documentIds.join(","));
  }
  if (query.topicId) params.set("topicId", query.topicId);
  if (query.questionType) params.set("questionType", query.questionType);
  if (query.difficulty) params.set("difficulty", query.difficulty);
  if (query.gradeLevel) params.set("gradeLevel", query.gradeLevel);
  if (query.language) params.set("language", query.language);
  if (query.verificationStatus !== undefined) {
    params.set("verificationStatus", String(query.verificationStatus));
  }
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());

  const { data, headers } = await aiRequest<QuestionDto[]>(`ai/questions?${params}`, {
    signal,
  });

  const total = Number(headers.get("x-total-count") ?? data.length);
  const limit = Number(headers.get("x-limit") ?? query.limit);
  const offset = Number(headers.get("x-offset") ?? query.offset);

  return {
    questions: Array.isArray(data) ? data : [],
    total: Number.isFinite(total) ? total : data.length,
    limit: Number.isFinite(limit) ? limit : query.limit,
    offset: Number.isFinite(offset) ? offset : query.offset,
  };
}

export async function getAiQuestionDetail(questionId: string): Promise<QuestionDto> {
  const { data } = await aiRequest<QuestionDto>(`ai/questions/${questionId}`);
  return data;
}

export async function editAiQuestion(
  questionId: string,
  payload: EditQuestionPayload,
): Promise<EditQuestionResult> {
  const { data } = await aiRequest<EditQuestionResult>(`ai/questions/${questionId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return data;
}

export async function verifyAiQuestion(
  questionId: string,
  status: 1 | 2,
): Promise<EditQuestionResult> {
  const { data } = await aiRequest<EditQuestionResult>(`ai/questions/${questionId}/verify`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  return data;
}

export function formatQuestionTypeLabel(questionType: string): string {
  const match = QUESTION_TYPE_OPTIONS.find((item) => item.value === questionType);
  if (match) return match.label;
  return questionType
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

export function formatDifficultyLabel(difficulty: string): string {
  if (!difficulty) return "";
  return difficulty[0].toUpperCase() + difficulty.slice(1).toLowerCase();
}

export function deriveGradeLevelFromClassName(className?: string | null): string {
  if (!className) return "";
  const match = className.match(/\b(\d{1,2})\b/);
  if (match) return match[1];
  const normalized = className
    .trim()
    .toLowerCase()
    .replace(/^class\s+/i, "")
    .replace(/^grade\s+/i, "")
    .replace(/\s+/g, "-");
  return normalized.slice(0, 50);
}
