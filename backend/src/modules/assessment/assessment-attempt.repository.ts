import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Knex } from 'knex';
import knexConnection from '../../db/connector/knex';
import { Logger } from '../../logger';
import {
  AssessmentQuestionTypeCode,
  AssessmentStatusCode,
  AssessmentTargetStatusCode,
  AttemptStatusCode,
  CODE_TO_ATTEMPT_STATUS,
  DETERMINISTIC_QUESTION_TYPES,
  QUESTION_TYPE_CODE_TO_LABEL,
  type AssessmentActor,
  type CorrectAnswerSnapshot,
  type DeliveryMode,
  type SnapshotOption,
} from './assessment.constants';
import type {
  AssessmentReportDto,
  AssessmentReportQuestionDto,
  AttemptResultQuestionDto,
  AttemptResultResponseDto,
  AttemptStartResponseDto,
  GradeAttemptDto,
  SaveAttemptAnswersDto,
  SavedAttemptAnswerDto,
  StudentPracticeQuestionDto,
  TeacherAttemptDetailDto,
  TeacherAttemptSummaryDto,
} from './dtos/assessment.dto';

interface AttemptRow {
  id: string;
  assessment_id: string;
  student_user_id: string;
  attempt_number: number;
  status: number;
  started_at: Date | string;
  expires_at: Date | string | null;
  submitted_at: Date | string | null;
  obtained_marks: string | number | null;
  total_marks_snapshot: string | number;
}

interface QuestionRow {
  id: string;
  assessment_id: string;
  question_text_snapshot: string;
  question_type: number;
  options_snapshot: SnapshotOption[] | string | null;
  correct_answer_snapshot: CorrectAnswerSnapshot | string | null;
  explanation_snapshot: string | null;
  marks: string | number | null;
  sequence_number: number;
}

interface AnswerRow {
  id: string;
  attempt_id: string;
  assessment_question_id: string;
  selected_options: string[] | string | null;
  answer_text: string | null;
  is_correct: boolean | null;
  marks_awarded: string | number | null;
  teacher_feedback: string | null;
  answered_at: Date | string;
}

function parseJson<T>(val: T | string | null | undefined, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export function gradeDeterministicAnswer(params: {
  questionType: number;
  correctAnswerSnapshot: CorrectAnswerSnapshot;
  marks: number;
  selectedOptions: string[] | null;
  answerText: string | null;
}): { isCorrect: boolean | null; marksAwarded: number | null } {
  const { questionType, correctAnswerSnapshot, marks, selectedOptions, answerText } = params;
  const hasSelection = Array.isArray(selectedOptions) && selectedOptions.length > 0;
  const trimmedText = answerText?.trim() ?? '';

  if (!hasSelection && !trimmedText) {
    return { isCorrect: false, marksAwarded: 0 };
  }

  if (!DETERMINISTIC_QUESTION_TYPES.has(questionType)) {
    return { isCorrect: null, marksAwarded: null };
  }

  if (questionType === AssessmentQuestionTypeCode.MCQ) {
    const expected = correctAnswerSnapshot.correctOptionIds?.[0];
    const isCorrect = Boolean(expected && selectedOptions?.length === 1 && selectedOptions[0] === expected);
    return { isCorrect, marksAwarded: isCorrect ? marks : 0 };
  }

  if (questionType === AssessmentQuestionTypeCode.MULTIPLE_SELECT) {
    const expectedSet = new Set(correctAnswerSnapshot.correctOptionIds ?? []);
    const actualSet = new Set(selectedOptions ?? []);
    const isCorrect =
      expectedSet.size > 0 &&
      expectedSet.size === actualSet.size &&
      [...expectedSet].every((id) => actualSet.has(id));
    return { isCorrect, marksAwarded: isCorrect ? marks : 0 };
  }

  if (questionType === AssessmentQuestionTypeCode.TRUE_FALSE) {
    const isCorrect =
      trimmedText.toLowerCase() === correctAnswerSnapshot.answerText.trim().toLowerCase();
    return { isCorrect, marksAwarded: isCorrect ? marks : 0 };
  }

  if (questionType === AssessmentQuestionTypeCode.NUMERICAL) {
    const expectedNum = Number(correctAnswerSnapshot.answerText.trim());
    const actualNum = Number(trimmedText);
    const isCorrect =
      Number.isFinite(expectedNum) &&
      Number.isFinite(actualNum) &&
      Math.abs(expectedNum - actualNum) <= 1e-4;
    return { isCorrect, marksAwarded: isCorrect ? marks : 0 };
  }

  return { isCorrect: null, marksAwarded: null };
}

@Injectable()
export class AssessmentAttemptRepository implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AssessmentAttemptRepository.name);
  private reconcileTimer: ReturnType<typeof setInterval> | null = null;

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.reconcileTimer = setInterval(() => {
      void this.reconcileExpiredAttempts().catch((err) => {
        this.logger.warn(`Failed to reconcile expired attempts: ${String(err)}`);
      });
    }, 60_000);
    this.reconcileTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
  }

  async startOrResumeAttempt(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<AttemptStartResponseDto> {
    const attempt = await knexConnection.transaction(async (trx) => {
      const assessment = await trx('assessments_table as a')
        .where({
          'a.id': assessmentId,
          'a.org_id': actor.orgId,
          'a.status': AssessmentStatusCode.PUBLISHED,
        })
        .whereIn('a.delivery_mode', ['assignment', 'test'])
        .andWhere(function branchFilter() {
          if (actor.branchId) {
            this.where('a.branch_id', actor.branchId);
          }
        })
        .whereExists(function checkEnrollmentAndTarget() {
          this.select(trx.raw('1'))
            .from('assessment_targets_table as t')
            .join('organisation_student_table as ost', function joinStudent() {
              this.on('ost.org_id', '=', 'a.org_id')
                .andOn('ost.branch_id', '=', 'a.branch_id')
                .andOn('ost.class_id', '=', 'a.class_id')
                .andOn('ost.academic_session_id', '=', 'a.academic_session_id');
            })
            .whereRaw('t.assessment_id = a.id')
            .andWhere('t.status', AssessmentTargetStatusCode.ACTIVE)
            .andWhere('ost.user_id', actor.uid)
            .andWhere('ost.status', 1)
            .andWhere(function matchGroup() {
              this.whereRaw('t.section_id = ost.section_id').orWhereRaw('t.batch_id = ost.batch_id');
            });
        })
        .first<{
          id: string;
          assessment_name: string;
          delivery_mode: DeliveryMode;
          duration_minutes: number | null;
          start_time: Date | string | null;
          end_time: Date | string | null;
          total_marks: string | number | null;
          passing_marks: string | number | null;
          max_attempts: number;
        }>(
          'a.id',
          'a.assessment_name',
          'a.delivery_mode',
          'a.duration_minutes',
          'a.start_time',
          'a.end_time',
          'a.total_marks',
          'a.passing_marks',
          'a.max_attempts',
        );

      if (!assessment) {
        throw new NotFoundException('Assessment not found or unavailable');
      }

      const now = new Date();
      if (assessment.start_time && new Date(assessment.start_time) > now) {
        throw new ForbiddenException('This assessment has not started yet');
      }
      if (assessment.end_time && new Date(assessment.end_time) <= now) {
        throw new ForbiddenException('This assessment availability window has closed');
      }

      const existingAttempts = await trx('assessment_attempts_table')
        .where({ assessment_id: assessmentId, student_user_id: actor.uid })
        .orderBy('attempt_number', 'asc')
        .forUpdate()
        .select<AttemptRow[]>('*');

      const inProgress = existingAttempts.find((a) => a.status === AttemptStatusCode.IN_PROGRESS);
      if (inProgress) {
        if (inProgress.expires_at && new Date(inProgress.expires_at) <= now) {
          await this.finalizeAttemptInTx(trx, inProgress, true);
        } else {
          return { assessment, row: inProgress };
        }
      }

      const maxAttempts = assessment.max_attempts ?? 1;
      if (existingAttempts.length >= maxAttempts) {
        throw new ConflictException('Maximum number of attempts reached for this assessment');
      }

      let expiresAt: Date | null = null;
      if (assessment.duration_minutes && assessment.duration_minutes > 0) {
        expiresAt = new Date(now.getTime() + assessment.duration_minutes * 60_000);
        if (assessment.end_time && new Date(assessment.end_time) < expiresAt) {
          expiresAt = new Date(assessment.end_time);
        }
      } else if (assessment.end_time) {
        expiresAt = new Date(assessment.end_time);
      }

      const newAttemptId = randomUUID();
      const attemptNumber = existingAttempts.length + 1;
      const totalMarksSnapshot = Number(assessment.total_marks ?? 0);

      const [inserted] = await trx('assessment_attempts_table')
        .insert({
          id: newAttemptId,
          assessment_id: assessmentId,
          student_user_id: actor.uid,
          attempt_number: attemptNumber,
          status: AttemptStatusCode.IN_PROGRESS,
          started_at: now,
          expires_at: expiresAt,
          total_marks_snapshot: totalMarksSnapshot,
        })
        .returning<AttemptRow[]>('*');

      return { assessment, row: inserted };
    });

    const [questionRows, answerRows] = await Promise.all([
      knexConnection('assessment_questions_table')
        .where({ assessment_id: assessmentId })
        .orderBy('sequence_number', 'asc')
        .select<QuestionRow[]>(
          'id',
          'question_text_snapshot',
          'question_type',
          'options_snapshot',
          'marks',
          'sequence_number',
        ),
      knexConnection('assessment_answers_table')
        .where({ attempt_id: attempt.row.id })
        .select<AnswerRow[]>('assessment_question_id', 'selected_options', 'answer_text', 'answered_at'),
    ]);

    const questions: StudentPracticeQuestionDto[] = questionRows.map((q) => ({
      id: q.id,
      sequenceNumber: q.sequence_number,
      questionType: QUESTION_TYPE_CODE_TO_LABEL[q.question_type] ?? String(q.question_type),
      questionText: q.question_text_snapshot,
      options: parseJson<SnapshotOption[] | null>(q.options_snapshot, null),
      marks: q.marks !== null ? Number(q.marks) : null,
    }));

    const savedAnswers: SavedAttemptAnswerDto[] = answerRows.map((a) => ({
      assessmentQuestionId: a.assessment_question_id,
      selectedOptions: parseJson<string[] | null>(a.selected_options, null),
      answerText: a.answer_text,
      answeredAt: toIso(a.answered_at) ?? '',
    }));

    return {
      attemptId: attempt.row.id,
      assessmentId,
      assessmentName: attempt.assessment.assessment_name,
      deliveryMode: attempt.assessment.delivery_mode,
      attemptNumber: attempt.row.attempt_number,
      status: CODE_TO_ATTEMPT_STATUS[attempt.row.status] ?? 'in_progress',
      serverTime: new Date().toISOString(),
      startedAt: toIso(attempt.row.started_at) ?? '',
      expiresAt: toIso(attempt.row.expires_at),
      durationMinutes: attempt.assessment.duration_minutes ?? null,
      totalMarks: Number(attempt.row.total_marks_snapshot),
      passingMarks:
        attempt.assessment.passing_marks !== null ? Number(attempt.assessment.passing_marks) : null,
      questions,
      savedAnswers,
    };
  }

  async saveAttemptAnswers(
    actor: AssessmentActor,
    attemptId: string,
    dto: SaveAttemptAnswersDto,
  ): Promise<{ saved: number; serverTime: string }> {
    const now = new Date();
    await knexConnection.transaction(async (trx) => {
      const attempt = await trx('assessment_attempts_table as att')
        .join('assessments_table as a', 'a.id', 'att.assessment_id')
        .where({
          'att.id': attemptId,
          'att.student_user_id': actor.uid,
          'a.org_id': actor.orgId,
        })
        .andWhere(function branchFilter() {
          if (actor.branchId) {
            this.where('a.branch_id', actor.branchId);
          }
        })
        .forUpdate('att')
        .first<AttemptRow>('att.*');

      if (!attempt) {
        throw new NotFoundException('Attempt not found');
      }
      if (attempt.status !== AttemptStatusCode.IN_PROGRESS) {
        throw new ConflictException('Cannot modify answers after submission');
      }
      if (attempt.expires_at && new Date(attempt.expires_at) <= now) {
        await this.finalizeAttemptInTx(trx, attempt, true);
        throw new ConflictException('Time has expired; your attempt was automatically submitted');
      }

      const distinctIds = [...new Set(dto.answers.map((a) => a.assessmentQuestionId))];
      const validQuestions =
        distinctIds.length > 0
          ? await trx('assessment_questions_table')
              .where({ assessment_id: attempt.assessment_id })
              .whereIn('id', distinctIds)
              .select<{ id: string }[]>('id')
          : [];
      const validIds = new Set(validQuestions.map((q) => q.id));

      const dedupedAnswers = new Map<
        string,
        {
          id: string;
          attempt_id: string;
          assessment_question_id: string;
          selected_options: string | null;
          answer_text: string | null;
          answered_at: Date;
          updated_at: Date;
        }
      >();

      for (const ans of dto.answers) {
        if (!validIds.has(ans.assessmentQuestionId)) {
          throw new BadRequestException(
            `Question ${ans.assessmentQuestionId} does not belong to this assessment`,
          );
        }
        dedupedAnswers.set(ans.assessmentQuestionId, {
          id: randomUUID(),
          attempt_id: attemptId,
          assessment_question_id: ans.assessmentQuestionId,
          selected_options: ans.selectedOptions ? JSON.stringify(ans.selectedOptions) : null,
          answer_text: ans.answerText ?? null,
          answered_at: now,
          updated_at: now,
        });
      }

      if (dedupedAnswers.size > 0) {
        await trx('assessment_answers_table')
          .insert([...dedupedAnswers.values()])
          .onConflict(['attempt_id', 'assessment_question_id'])
          .merge({
            selected_options: trx.raw('excluded.selected_options'),
            answer_text: trx.raw('excluded.answer_text'),
            updated_at: now,
          });
      }
    });

    return { saved: dto.answers.length, serverTime: now.toISOString() };
  }

  async submitAttempt(
    actor: AssessmentActor,
    attemptId: string,
  ): Promise<AttemptResultResponseDto> {
    await knexConnection.transaction(async (trx) => {
      const attempt = await trx('assessment_attempts_table as att')
        .join('assessments_table as a', 'a.id', 'att.assessment_id')
        .where({
          'att.id': attemptId,
          'att.student_user_id': actor.uid,
          'a.org_id': actor.orgId,
        })
        .andWhere(function branchFilter() {
          if (actor.branchId) {
            this.where('a.branch_id', actor.branchId);
          }
        })
        .forUpdate('att')
        .first<AttemptRow>('att.*');

      if (!attempt) {
        throw new NotFoundException('Attempt not found');
      }
      if (attempt.status !== AttemptStatusCode.IN_PROGRESS) {
        return;
      }
      const isExpired = Boolean(attempt.expires_at && new Date(attempt.expires_at) <= new Date());
      await this.finalizeAttemptInTx(trx, attempt, isExpired);
    });

    return this.getAttemptResult(actor, attemptId);
  }

  async getAttemptResult(
    actor: AssessmentActor,
    attemptId: string,
  ): Promise<AttemptResultResponseDto> {
    // Lazy expiry finalization if needed
    await knexConnection.transaction(async (trx) => {
      const attempt = await trx('assessment_attempts_table as att')
        .join('assessments_table as a', 'a.id', 'att.assessment_id')
        .where({
          'att.id': attemptId,
          'att.student_user_id': actor.uid,
          'a.org_id': actor.orgId,
        })
        .andWhere(function branchFilter() {
          if (actor.branchId) {
            this.where('a.branch_id', actor.branchId);
          }
        })
        .forUpdate('att')
        .first<AttemptRow>('att.*');

      if (!attempt) {
        throw new NotFoundException('Attempt not found');
      }
      if (attempt.status === AttemptStatusCode.IN_PROGRESS && attempt.expires_at && new Date(attempt.expires_at) <= new Date()) {
        await this.finalizeAttemptInTx(trx, attempt, true);
      }
    });

    const row = await knexConnection('assessment_attempts_table as att')
      .join('assessments_table as a', 'a.id', 'att.assessment_id')
      .where({
        'att.id': attemptId,
        'att.student_user_id': actor.uid,
        'a.org_id': actor.orgId,
      })
      .andWhere(function branchFilter() {
        if (actor.branchId) {
          this.where('a.branch_id', actor.branchId);
        }
      })
      .first<
        AttemptRow & {
          assessment_name: string;
          delivery_mode: DeliveryMode;
          passing_marks: string | number | null;
          results_released_at: Date | string | null;
        }
      >(
        'att.*',
        'a.assessment_name',
        'a.delivery_mode',
        'a.passing_marks',
        'a.results_released_at',
      );

    if (!row) {
      throw new NotFoundException('Attempt not found');
    }

    const resultsReleased =
      row.results_released_at !== null && row.status !== AttemptStatusCode.IN_PROGRESS;
    if (!resultsReleased) {
      return {
        attemptId: row.id,
        assessmentId: row.assessment_id,
        assessmentName: row.assessment_name,
        deliveryMode: row.delivery_mode,
        attemptNumber: row.attempt_number,
        status: CODE_TO_ATTEMPT_STATUS[row.status] ?? 'in_progress',
        startedAt: toIso(row.started_at) ?? '',
        submittedAt: toIso(row.submitted_at),
        resultsReleased: false,
        totalMarksSnapshot: Number(row.total_marks_snapshot),
        passingMarks: row.passing_marks !== null ? Number(row.passing_marks) : null,
        obtainedMarks: null,
        pendingManualGrading: row.status !== AttemptStatusCode.GRADED,
      };
    }

    const [questionRows, answerRows] = await Promise.all([
      knexConnection('assessment_questions_table')
        .where({ assessment_id: row.assessment_id })
        .orderBy('sequence_number', 'asc')
        .select<QuestionRow[]>('*'),
      knexConnection('assessment_answers_table')
        .where({ attempt_id: row.id })
        .select<AnswerRow[]>('*'),
    ]);

    const answerByQ = new Map(answerRows.map((a) => [a.assessment_question_id, a]));
    const questions: AttemptResultQuestionDto[] = questionRows.map((q) => {
      const ans = answerByQ.get(q.id);
      const ansSnapshot = parseJson<CorrectAnswerSnapshot>(q.correct_answer_snapshot, {
        answerText: '',
      });
      return {
        id: q.id,
        sequenceNumber: q.sequence_number,
        questionType: QUESTION_TYPE_CODE_TO_LABEL[q.question_type] ?? String(q.question_type),
        questionText: q.question_text_snapshot,
        options: parseJson<SnapshotOption[] | null>(q.options_snapshot, null),
        marks: q.marks !== null ? Number(q.marks) : null,
        correctOptionIds: ansSnapshot.correctOptionIds ?? [],
        correctAnswer: ansSnapshot.answerText ?? '',
        explanation: q.explanation_snapshot ?? null,
        selectedOptions: ans ? parseJson<string[] | null>(ans.selected_options, null) : null,
        answerText: ans?.answer_text ?? null,
        isCorrect: ans?.is_correct ?? null,
        marksAwarded: ans?.marks_awarded !== null && ans?.marks_awarded !== undefined ? Number(ans.marks_awarded) : null,
        teacherFeedback: ans?.teacher_feedback ?? null,
      };
    });

    return {
      attemptId: row.id,
      assessmentId: row.assessment_id,
      assessmentName: row.assessment_name,
      deliveryMode: row.delivery_mode,
      attemptNumber: row.attempt_number,
      status: CODE_TO_ATTEMPT_STATUS[row.status] ?? 'in_progress',
      startedAt: toIso(row.started_at) ?? '',
      submittedAt: toIso(row.submitted_at),
      resultsReleased: true,
      totalMarksSnapshot: Number(row.total_marks_snapshot),
      passingMarks: row.passing_marks !== null ? Number(row.passing_marks) : null,
      obtainedMarks: row.obtained_marks !== null ? Number(row.obtained_marks) : null,
      pendingManualGrading: row.status !== AttemptStatusCode.GRADED,
      questions,
    };
  }

  async listTeacherAttempts(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<TeacherAttemptSummaryDto[]> {
    await this.verifyTeacherAssessmentHeader(actor, assessmentId);

    // Reconcile any expired attempts for this assessment before listing
    await this.reconcileExpiredAttempts(assessmentId);

    const rows = await knexConnection('assessment_attempts_table as att')
      .leftJoin('users_table as u', 'u.id', 'att.student_user_id')
      .where({ 'att.assessment_id': assessmentId })
      .orderBy('att.submitted_at', 'desc')
      .orderBy('att.started_at', 'desc')
      .select<
        (AttemptRow & { first_name: string | null; last_name: string | null })[]
      >(
        'att.id',
        'att.student_user_id',
        'att.attempt_number',
        'att.status',
        'att.started_at',
        'att.expires_at',
        'att.submitted_at',
        'att.obtained_marks',
        'att.total_marks_snapshot',
        'u.first_name',
        'u.last_name',
      );

    return rows.map((r) => ({
      attemptId: r.id,
      studentUserId: r.student_user_id,
      studentName: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || null,
      attemptNumber: r.attempt_number,
      status: CODE_TO_ATTEMPT_STATUS[r.status] ?? 'in_progress',
      startedAt: toIso(r.started_at) ?? '',
      expiresAt: toIso(r.expires_at),
      submittedAt: toIso(r.submitted_at),
      obtainedMarks: r.obtained_marks !== null ? Number(r.obtained_marks) : null,
      totalMarksSnapshot: Number(r.total_marks_snapshot),
    }));
  }

  async getAttemptForGrading(
    actor: AssessmentActor,
    assessmentId: string,
    attemptId: string,
  ): Promise<TeacherAttemptDetailDto> {
    const header = await this.verifyTeacherAssessmentHeader(actor, assessmentId);

    const attempt = await knexConnection('assessment_attempts_table as att')
      .leftJoin('users_table as u', 'u.id', 'att.student_user_id')
      .where({ 'att.id': attemptId, 'att.assessment_id': assessmentId })
      .first<AttemptRow & { first_name: string | null; last_name: string | null }>(
        'att.*',
        'u.first_name',
        'u.last_name',
      );
    if (!attempt) {
      throw new NotFoundException('Attempt not found');
    }

    const [questionRows, answerRows] = await Promise.all([
      knexConnection('assessment_questions_table')
        .where({ assessment_id: assessmentId })
        .orderBy('sequence_number', 'asc')
        .select<QuestionRow[]>('*'),
      knexConnection('assessment_answers_table')
        .where({ attempt_id: attemptId })
        .select<AnswerRow[]>('*'),
    ]);

    const answerByQ = new Map(answerRows.map((a) => [a.assessment_question_id, a]));
    const questions: AttemptResultQuestionDto[] = questionRows.map((q) => {
      const ans = answerByQ.get(q.id);
      const ansSnapshot = parseJson<CorrectAnswerSnapshot>(q.correct_answer_snapshot, {
        answerText: '',
      });
      return {
        id: q.id,
        sequenceNumber: q.sequence_number,
        questionType: QUESTION_TYPE_CODE_TO_LABEL[q.question_type] ?? String(q.question_type),
        questionText: q.question_text_snapshot,
        options: parseJson<SnapshotOption[] | null>(q.options_snapshot, null),
        marks: q.marks !== null ? Number(q.marks) : null,
        correctOptionIds: ansSnapshot.correctOptionIds ?? [],
        correctAnswer: ansSnapshot.answerText ?? '',
        explanation: q.explanation_snapshot ?? null,
        selectedOptions: ans ? parseJson<string[] | null>(ans.selected_options, null) : null,
        answerText: ans?.answer_text ?? null,
        isCorrect: ans?.is_correct ?? null,
        marksAwarded:
          ans?.marks_awarded !== null && ans?.marks_awarded !== undefined
            ? Number(ans.marks_awarded)
            : null,
        teacherFeedback: ans?.teacher_feedback ?? null,
      };
    });

    return {
      attemptId: attempt.id,
      assessmentId,
      assessmentName: header.assessment_name,
      studentUserId: attempt.student_user_id,
      studentName: `${attempt.first_name ?? ''} ${attempt.last_name ?? ''}`.trim() || null,
      attemptNumber: attempt.attempt_number,
      status: CODE_TO_ATTEMPT_STATUS[attempt.status] ?? 'in_progress',
      startedAt: toIso(attempt.started_at) ?? '',
      expiresAt: toIso(attempt.expires_at),
      submittedAt: toIso(attempt.submitted_at),
      obtainedMarks: attempt.obtained_marks !== null ? Number(attempt.obtained_marks) : null,
      totalMarksSnapshot: Number(attempt.total_marks_snapshot),
      questions,
    };
  }

  async gradeAttempt(
    actor: AssessmentActor,
    assessmentId: string,
    attemptId: string,
    dto: GradeAttemptDto,
  ): Promise<TeacherAttemptDetailDto> {
    await this.verifyTeacherAssessmentHeader(actor, assessmentId);

    await knexConnection.transaction(async (trx) => {
      const attempt = await trx('assessment_attempts_table')
        .where({ id: attemptId, assessment_id: assessmentId })
        .forUpdate()
        .first<AttemptRow>('*');
      if (!attempt) {
        throw new NotFoundException('Attempt not found');
      }
      if (attempt.status === AttemptStatusCode.IN_PROGRESS) {
        throw new ConflictException('Cannot grade an attempt that has not been submitted yet');
      }

      const questionRows = await trx('assessment_questions_table')
        .where({ assessment_id: assessmentId })
        .select<QuestionRow[]>('id', 'marks');
      const maxMarksByQ = new Map(
        questionRows.map((q) => [q.id, q.marks !== null ? Number(q.marks) : 0]),
      );

      const now = new Date();
      const dedupedGrades = new Map<
        string,
        {
          id: string;
          attempt_id: string;
          assessment_question_id: string;
          is_correct: boolean;
          marks_awarded: number;
          teacher_feedback: string | null;
          answered_at: Date;
          updated_at: Date;
        }
      >();

      for (const item of dto.grades) {
        const maxMarks = maxMarksByQ.get(item.assessmentQuestionId);
        if (maxMarks === undefined) {
          throw new BadRequestException(
            `Question ${item.assessmentQuestionId} does not belong to this assessment`,
          );
        }
        if (item.marksAwarded < 0 || item.marksAwarded > maxMarks) {
          throw new BadRequestException(
            `Awarded marks (${item.marksAwarded}) must be between 0 and ${maxMarks}`,
          );
        }

        const isCorrect = item.isCorrect ?? item.marksAwarded >= maxMarks;
        dedupedGrades.set(item.assessmentQuestionId, {
          id: randomUUID(),
          attempt_id: attemptId,
          assessment_question_id: item.assessmentQuestionId,
          is_correct: isCorrect,
          marks_awarded: item.marksAwarded,
          teacher_feedback: item.teacherFeedback?.trim() || null,
          answered_at: now,
          updated_at: now,
        });
      }

      if (dedupedGrades.size > 0) {
        await trx('assessment_answers_table')
          .insert([...dedupedGrades.values()])
          .onConflict(['attempt_id', 'assessment_question_id'])
          .merge({
            is_correct: trx.raw('excluded.is_correct'),
            marks_awarded: trx.raw('excluded.marks_awarded'),
            teacher_feedback: trx.raw('excluded.teacher_feedback'),
            updated_at: now,
          });
      }

      const totals = await trx('assessment_questions_table as q')
        .leftJoin('assessment_answers_table as ans', function joinAnswer() {
          this.on('ans.assessment_question_id', '=', 'q.id').andOnVal(
            'ans.attempt_id',
            '=',
            attemptId,
          );
        })
        .where('q.assessment_id', assessmentId)
        .first<{ total_obtained: string | number | null; any_pending: boolean | null }>(
          trx.raw('COALESCE(SUM(ans.marks_awarded), 0) as total_obtained'),
          trx.raw('COALESCE(BOOL_OR(ans.marks_awarded IS NULL), false) as any_pending'),
        );

      const totalObtained = Number(totals?.total_obtained ?? 0);
      const anyPending = Boolean(totals?.any_pending);

      await trx('assessment_attempts_table')
        .where({ id: attemptId })
        .update({
          obtained_marks: Math.round(totalObtained * 100) / 100,
          status: anyPending ? attempt.status : AttemptStatusCode.GRADED,
          graded_by: actor.uid,
          graded_at: now,
        });
    });

    return this.getAttemptForGrading(actor, assessmentId, attemptId);
  }

  async getAssessmentReport(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<AssessmentReportDto> {
    const header = await this.verifyTeacherAssessmentHeader(actor, assessmentId);
    await this.reconcileExpiredAttempts(assessmentId);

    const passingMarks = header.passing_marks !== null ? Number(header.passing_marks) : null;

    const [attemptStats, questionRows, answerStats] = await Promise.all([
      knexConnection('assessment_attempts_table')
        .where({ assessment_id: assessmentId })
        .first<{
          total_attempts: string | number;
          in_progress_count: string | number;
          pending_manual_count: string | number;
          graded_count: string | number;
          average_marks: string | number | null;
          highest_marks: string | number | null;
          lowest_marks: string | number | null;
          pass_count: string | number;
        }>(
          knexConnection.raw('COUNT(*)::int as total_attempts'),
          knexConnection.raw(
            `COUNT(*) FILTER (WHERE status = ${AttemptStatusCode.IN_PROGRESS})::int as in_progress_count`,
          ),
          knexConnection.raw(
            `COUNT(*) FILTER (WHERE status IN (${AttemptStatusCode.SUBMITTED}, ${AttemptStatusCode.AUTO_SUBMITTED}))::int as pending_manual_count`,
          ),
          knexConnection.raw(
            `COUNT(*) FILTER (WHERE status = ${AttemptStatusCode.GRADED} AND obtained_marks IS NOT NULL)::int as graded_count`,
          ),
          knexConnection.raw(
            `AVG(obtained_marks) FILTER (WHERE status = ${AttemptStatusCode.GRADED} AND obtained_marks IS NOT NULL) as average_marks`,
          ),
          knexConnection.raw(
            `MAX(obtained_marks) FILTER (WHERE status = ${AttemptStatusCode.GRADED} AND obtained_marks IS NOT NULL) as highest_marks`,
          ),
          knexConnection.raw(
            `MIN(obtained_marks) FILTER (WHERE status = ${AttemptStatusCode.GRADED} AND obtained_marks IS NOT NULL) as lowest_marks`,
          ),
          passingMarks !== null
            ? knexConnection.raw(
                `COUNT(*) FILTER (WHERE status = ${AttemptStatusCode.GRADED} AND obtained_marks IS NOT NULL AND obtained_marks >= ?)::int as pass_count`,
                [passingMarks],
              )
            : knexConnection.raw('0::int as pass_count'),
        ),
      knexConnection('assessment_questions_table')
        .where({ assessment_id: assessmentId })
        .orderBy('sequence_number', 'asc')
        .select<QuestionRow[]>('id', 'sequence_number', 'question_text_snapshot', 'question_type', 'marks'),
      knexConnection('assessment_answers_table as ans')
        .join('assessment_attempts_table as att', 'att.id', 'ans.attempt_id')
        .where('att.assessment_id', assessmentId)
        .whereNot('att.status', AttemptStatusCode.IN_PROGRESS)
        .groupBy('ans.assessment_question_id')
        .select<{
          assessment_question_id: string;
          answered_count: string | number;
          correct_count: string | number;
          avg_awarded: string | number | null;
        }[]>(
          'ans.assessment_question_id',
          knexConnection.raw('COUNT(*) as answered_count'),
          knexConnection.raw('SUM(CASE WHEN ans.is_correct = true THEN 1 ELSE 0 END) as correct_count'),
          knexConnection.raw('AVG(ans.marks_awarded) as avg_awarded'),
        ),
    ]);

    const totalAttempts = Number(attemptStats?.total_attempts ?? 0);
    const inProgressCount = Number(attemptStats?.in_progress_count ?? 0);
    const pendingManualCount = Number(attemptStats?.pending_manual_count ?? 0);
    const gradedCount = Number(attemptStats?.graded_count ?? 0);
    const passCount = Number(attemptStats?.pass_count ?? 0);

    const statsByQ = new Map(answerStats.map((s) => [s.assessment_question_id, s]));
    const questions: AssessmentReportQuestionDto[] = questionRows.map((q) => {
      const stat = statsByQ.get(q.id);
      return {
        assessmentQuestionId: q.id,
        sequenceNumber: q.sequence_number,
        questionText: q.question_text_snapshot,
        questionType: QUESTION_TYPE_CODE_TO_LABEL[q.question_type] ?? String(q.question_type),
        maxMarks: q.marks !== null ? Number(q.marks) : 0,
        answeredCount: stat ? Number(stat.answered_count) : 0,
        correctCount: stat ? Number(stat.correct_count) : 0,
        averageAwarded:
          stat?.avg_awarded !== null && stat?.avg_awarded !== undefined
            ? Math.round(Number(stat.avg_awarded) * 100) / 100
            : null,
      };
    });

    return {
      assessmentId,
      assessmentName: header.assessment_name,
      totalMarks: header.total_marks !== null ? Number(header.total_marks) : null,
      passingMarks,
      totalAttempts,
      inProgressCount,
      pendingManualCount,
      gradedCount,
      averageMarks:
        gradedCount > 0 && attemptStats?.average_marks !== null && attemptStats?.average_marks !== undefined
          ? Math.round(Number(attemptStats.average_marks) * 100) / 100
          : null,
      highestMarks:
        gradedCount > 0 && attemptStats?.highest_marks !== null && attemptStats?.highest_marks !== undefined
          ? Number(attemptStats.highest_marks)
          : null,
      lowestMarks:
        gradedCount > 0 && attemptStats?.lowest_marks !== null && attemptStats?.lowest_marks !== undefined
          ? Number(attemptStats.lowest_marks)
          : null,
      passCount,
      passRate:
        passingMarks !== null && gradedCount > 0
          ? Math.round((passCount / gradedCount) * 1000) / 10
          : null,
      questions,
    };
  }

  private async verifyTeacherAssessmentHeader(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<{
    id: string;
    branch_id: string;
    subject_id: string;
    academic_session_id: string;
    created_by: string;
    assessment_name: string;
    total_marks: string | number | null;
    passing_marks: string | number | null;
  }> {
    const header = await knexConnection('assessments_table')
      .where({ id: assessmentId, org_id: actor.orgId })
      .first<{
        id: string;
        branch_id: string;
        subject_id: string;
        academic_session_id: string;
        created_by: string;
        assessment_name: string;
        total_marks: string | number | null;
        passing_marks: string | number | null;
      }>(
        'id',
        'branch_id',
        'subject_id',
        'academic_session_id',
        'created_by',
        'assessment_name',
        'total_marks',
        'passing_marks',
      );
    if (!header) {
      throw new NotFoundException('Assessment not found');
    }
    if (actor.branchId && actor.branchId !== header.branch_id) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }
    if (actor.role === 'teacher' && header.created_by !== actor.uid) {
      const assigned = await knexConnection('assessment_targets_table as t')
        .where({ 't.assessment_id': assessmentId, 't.status': AssessmentTargetStatusCode.ACTIVE })
        .andWhere(function matchAssignment() {
          this.whereExists(function secMap() {
            this.select(1)
              .from('section_subjects_table as ss')
              .whereRaw('ss.section_id = t.section_id')
              .andWhere('ss.subject_id', header.subject_id)
              .andWhere('ss.academic_session_id', header.academic_session_id)
              .andWhere('ss.teacher_user_id', actor.uid);
          }).orWhereExists(function batchMap() {
            this.select(1)
              .from('batch_subjects_table as bs')
              .whereRaw('bs.batch_id = t.batch_id')
              .andWhere('bs.subject_id', header.subject_id)
              .andWhere('bs.academic_session_id', header.academic_session_id)
              .andWhere('bs.teacher_user_id', actor.uid);
          });
        })
        .first<{ id: string }>('t.id');
      if (!assigned) {
        throw new ForbiddenException('You are not authorized to access this assessment');
      }
    }
    return header;
  }

  async reconcileExpiredAttempts(assessmentId?: string): Promise<number> {
    return knexConnection.transaction(async (trx) => {
      const query = trx('assessment_attempts_table')
        .where('status', AttemptStatusCode.IN_PROGRESS)
        .whereNotNull('expires_at')
        .andWhere('expires_at', '<=', trx.fn.now())
        .limit(50)
        .forUpdate()
        .skipLocked();

      if (assessmentId) {
        query.andWhere('assessment_id', assessmentId);
      }

      const expired = await query.select<AttemptRow[]>('*');
      for (const attempt of expired) {
        await this.finalizeAttemptInTx(trx, attempt, true);
      }
      return expired.length;
    });
  }

  private async finalizeAttemptInTx(
    trx: Knex.Transaction,
    attempt: AttemptRow,
    autoSubmitted: boolean,
  ): Promise<void> {
    const [questionRows, answerRows] = await Promise.all([
      trx('assessment_questions_table')
        .where({ assessment_id: attempt.assessment_id })
        .select<
          Pick<QuestionRow, 'id' | 'question_type' | 'correct_answer_snapshot' | 'marks'>[]
        >('id', 'question_type', 'correct_answer_snapshot', 'marks'),
      trx('assessment_answers_table')
        .where({ attempt_id: attempt.id })
        .select<
          Pick<AnswerRow, 'id' | 'assessment_question_id' | 'selected_options' | 'answer_text'>[]
        >('id', 'assessment_question_id', 'selected_options', 'answer_text'),
    ]);

    const answerByQ = new Map(answerRows.map((a) => [a.assessment_question_id, a]));
    let totalObtained = 0;
    let hasPendingManual = false;
    const now = new Date();
    const answerUpdates: Array<{ id: string; isCorrect: boolean | null; marksAwarded: number | null }> = [];

    for (const q of questionRows) {
      const ans = answerByQ.get(q.id);
      const ansSnapshot = parseJson<CorrectAnswerSnapshot>(q.correct_answer_snapshot, {
        answerText: '',
      });
      const marks = q.marks !== null ? Number(q.marks) : 0;
      const selectedOptions = ans ? parseJson<string[] | null>(ans.selected_options, null) : null;
      const answerText = ans?.answer_text ?? null;

      const graded = gradeDeterministicAnswer({
        questionType: q.question_type,
        correctAnswerSnapshot: ansSnapshot,
        marks,
        selectedOptions,
        answerText,
      });

      if (graded.marksAwarded === null) {
        hasPendingManual = true;
      } else {
        totalObtained += graded.marksAwarded;
      }

      if (ans) {
        answerUpdates.push({
          id: ans.id,
          isCorrect: graded.isCorrect,
          marksAwarded: graded.marksAwarded,
        });
      }
    }

    if (answerUpdates.length > 0) {
      const placeholders = answerUpdates.map(() => '(?, ?, ?)').join(', ');
      const bindings: Knex.RawBinding[] = [now];
      for (const u of answerUpdates) {
        bindings.push(u.id, u.isCorrect, u.marksAwarded);
      }
      await trx.raw(
        `UPDATE assessment_answers_table AS ans
         SET is_correct = v.is_correct::boolean,
             marks_awarded = v.marks_awarded::numeric,
             updated_at = ?
         FROM (VALUES ${placeholders}) AS v(id, is_correct, marks_awarded)
         WHERE ans.id = v.id::uuid`,
        bindings,
      );
    }

    const finalStatus: AttemptStatusCode = hasPendingManual
      ? autoSubmitted
        ? AttemptStatusCode.AUTO_SUBMITTED
        : AttemptStatusCode.SUBMITTED
      : AttemptStatusCode.GRADED;

    await trx('assessment_attempts_table')
      .where({ id: attempt.id })
      .update({
        status: finalStatus,
        submitted_at: now,
        obtained_marks: Math.round(totalObtained * 100) / 100,
        graded_at: hasPendingManual ? null : now,
      });
  }
}
