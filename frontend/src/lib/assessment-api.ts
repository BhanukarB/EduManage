import { api } from "@/lib/api";

export type DeliveryMode = "practice" | "assignment" | "test";
export type AnswerReleaseMode = "hidden" | "immediate" | "manual";
export type AssessmentStatus = "draft" | "published" | "closed" | "archived";
export type AttemptStatus = "in_progress" | "submitted" | "auto_submitted" | "graded";

export interface SnapshotOption {
  id: string;
  text: string;
}

export interface EligibleTargetOption {
  groupType: "sections" | "batches";
  groupId: string;
  groupName: string;
  academicSessionId: string;
}

export interface AssessmentTargetView {
  id: string;
  groupType: "sections" | "batches";
  groupId: string;
  groupName: string;
  status: string;
  assignedAt: string;
}

export interface TeacherAssessmentListItem {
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
  targets: AssessmentTargetView[];
  createdBy: string;
  createdByName: string | null;
  publishedAt: string | null;
  resultsReleasedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherAssessmentQuestion {
  id: string;
  sourceType: "ai" | "bank";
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

export interface TeacherAssessmentDetail extends TeacherAssessmentListItem {
  questions: TeacherAssessmentQuestion[];
}

export interface TeacherAssessmentPage {
  items: TeacherAssessmentListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StudentAttemptSummary {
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

export interface StudentAssessmentListItem {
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
  latestAttempt?: StudentAttemptSummary | null;
}

export interface StudentAssessmentPage {
  items: StudentAssessmentListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface StudentPracticeQuestion {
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

export interface StudentAssessmentDetail extends StudentAssessmentListItem {
  subjectId: string;
  classId: string;
  branchId: string;
  questions: StudentPracticeQuestion[];
}

export interface BankQuestion {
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

export interface BankQuestionPage {
  items: BankQuestion[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateBankQuestionInput {
  subjectId: string;
  branchId?: string;
  classId?: string;
  questionText: string;
  questionType: string;
  difficultyLevel?: number;
  defaultMarks?: number;
  options?: string[];
  correctOptions?: string[];
  correctAnswer: string;
  explanation?: string;
}

export interface CreateAssessmentInput {
  assessmentName: string;
  deliveryMode?: DeliveryMode;
  branchId: string;
  classId: string;
  subjectId: string;
  academicSessionId?: string;
  description?: string;
  answerReleaseMode?: AnswerReleaseMode;
  passingMarks?: number;
  durationMinutes?: number;
  startTime?: string;
  endTime?: string;
  maxAttempts?: number;
  questions: Array<{
    sourceType: "ai" | "bank";
    questionId: string;
    sourceUpdatedAt?: string;
    marks?: number;
  }>;
  targets?: Array<{ sectionId?: string; batchId?: string }>;
  publish?: boolean;
}

export interface SavedAttemptAnswer {
  assessmentQuestionId: string;
  selectedOptions: string[] | null;
  answerText: string | null;
  answeredAt: string;
}

export interface AttemptStartResponse {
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
  questions: StudentPracticeQuestion[];
  savedAnswers: SavedAttemptAnswer[];
}

export interface AttemptResultQuestion extends StudentPracticeQuestion {
  selectedOptions: string[] | null;
  answerText: string | null;
  isCorrect: boolean | null;
  marksAwarded: number | null;
  teacherFeedback: string | null;
}

export interface AttemptResultResponse {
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
  questions?: AttemptResultQuestion[];
}

export interface TeacherAttemptSummary {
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

export interface TeacherAttemptDetail extends TeacherAttemptSummary {
  assessmentId: string;
  assessmentName: string;
  questions: AttemptResultQuestion[];
}

export interface AssessmentReportQuestion {
  assessmentQuestionId: string;
  sequenceNumber: number;
  questionText: string;
  questionType: string;
  maxMarks: number;
  answeredCount: number;
  correctCount: number;
  averageAwarded: number | null;
}

export interface AssessmentReport {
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
  questions: AssessmentReportQuestion[];
}

export async function listEligibleAssessmentTargets(params: {
  branchId: string;
  classId: string;
  subjectId: string;
  academicSessionId?: string;
}): Promise<EligibleTargetOption[]> {
  const sp = new URLSearchParams({
    branchId: params.branchId,
    classId: params.classId,
    subjectId: params.subjectId,
  });
  if (params.academicSessionId) sp.set("academicSessionId", params.academicSessionId);
  return api<EligibleTargetOption[]>(`/assessments/targets?${sp.toString()}`);
}

export async function createAssessment(
  payload: CreateAssessmentInput,
): Promise<TeacherAssessmentDetail> {
  return api<TeacherAssessmentDetail>("/assessments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getTeacherAssessment(id: string): Promise<TeacherAssessmentDetail> {
  return api<TeacherAssessmentDetail>(`/assessments/${id}`);
}

export async function publishAssessment(
  id: string,
  targets: Array<{ sectionId?: string; batchId?: string }>,
  answerReleaseMode?: AnswerReleaseMode,
): Promise<TeacherAssessmentDetail> {
  return api<TeacherAssessmentDetail>(`/assessments/${id}/publish`, {
    method: "POST",
    body: JSON.stringify({ targets, ...(answerReleaseMode ? { answerReleaseMode } : {}) }),
  });
}

export async function releaseAssessmentAnswers(id: string): Promise<TeacherAssessmentDetail> {
  return api<TeacherAssessmentDetail>(`/assessments/${id}/release-answers`, {
    method: "POST",
  });
}

export async function closeAssessment(id: string): Promise<TeacherAssessmentDetail> {
  return api<TeacherAssessmentDetail>(`/assessments/${id}/close`, {
    method: "POST",
  });
}

export async function listAssessmentAttempts(id: string): Promise<TeacherAttemptSummary[]> {
  return api<TeacherAttemptSummary[]>(`/assessments/${id}/attempts`);
}

export async function getAttemptForGrading(
  assessmentId: string,
  attemptId: string,
): Promise<TeacherAttemptDetail> {
  return api<TeacherAttemptDetail>(`/assessments/${assessmentId}/attempts/${attemptId}`);
}

export async function gradeAttempt(
  assessmentId: string,
  attemptId: string,
  grades: Array<{
    assessmentQuestionId: string;
    marksAwarded: number;
    isCorrect?: boolean;
    teacherFeedback?: string;
  }>,
): Promise<TeacherAttemptDetail> {
  return api<TeacherAttemptDetail>(`/assessments/${assessmentId}/attempts/${attemptId}/grade`, {
    method: "POST",
    body: JSON.stringify({ grades }),
  });
}

export async function getAssessmentReport(assessmentId: string): Promise<AssessmentReport> {
  return api<AssessmentReport>(`/assessments/${assessmentId}/report`);
}

export async function createBankQuestion(payload: CreateBankQuestionInput): Promise<BankQuestion> {
  return api<BankQuestion>("/question-bank", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteBankQuestion(id: string): Promise<{ deleted: true }> {
  return api<{ deleted: true }>(`/question-bank/${id}`, {
    method: "DELETE",
  });
}

export async function getStudentAssessment(id: string): Promise<StudentAssessmentDetail> {
  return api<StudentAssessmentDetail>(`/student/assessments/${id}`);
}

export async function startAssessmentAttempt(assessmentId: string): Promise<AttemptStartResponse> {
  return api<AttemptStartResponse>(`/student/assessments/${assessmentId}/start`, {
    method: "POST",
  });
}

export async function saveAttemptAnswers(
  attemptId: string,
  answers: Array<{
    assessmentQuestionId: string;
    selectedOptions?: string[];
    answerText?: string;
  }>,
): Promise<{ saved: number; serverTime: string }> {
  return api<{ saved: number; serverTime: string }>(
    `/student/assessment-attempts/${attemptId}/answers`,
    {
      method: "PUT",
      body: JSON.stringify({ answers }),
    },
  );
}

export async function submitAssessmentAttempt(attemptId: string): Promise<AttemptResultResponse> {
  return api<AttemptResultResponse>(`/student/assessment-attempts/${attemptId}/submit`, {
    method: "POST",
  });
}

export async function getAttemptResult(attemptId: string): Promise<AttemptResultResponse> {
  return api<AttemptResultResponse>(`/student/assessment-attempts/${attemptId}/result`);
}
