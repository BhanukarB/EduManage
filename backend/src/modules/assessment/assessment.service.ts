import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Logger } from '../../logger';
import { NotificationsService } from '../notifications/notifications.service';
import {
  NotificationEventCode,
  NotificationRecordType,
} from '../notifications/enums/notification.enum';
import {
  AI_QUESTION_TYPE_MAP,
  AssessmentQuestionTypeCode,
  type AnswerReleaseMode,
  type AssessmentActor,
  type DeliveryMode,
  type NormalizedQuestionSnapshot,
  type ResolvedAiQuestion,
  type SnapshotOption,
} from './assessment.constants';
import { AssessmentRepository, normalizeTargets } from './assessment.repository';
import { QuestionBankRepository } from './question-bank.repository';
import type {
  AssessmentQuestionSelectionDto,
  CreateAssessmentDto,
  EligibleTargetOptionDto,
  ListAssessmentsQueryDto,
  ListEligibleTargetsQueryDto,
  ListStudentAssessmentsQueryDto,
  PublishAssessmentDto,
  StudentAssessmentDetailDto,
  StudentAssessmentPageDto,
  TeacherAssessmentDetailDto,
  TeacherAssessmentPageDto,
  UpdateAssessmentDto,
} from './dtos/assessment.dto';

export interface AiBulkResolver {
  resolveQuestions(params: {
    questionIds: string[];
    allowedDocumentIds: string[];
    forwardHeaders: Record<string, string>;
  }): Promise<ResolvedAiQuestion[]>;
}

@Injectable()
export class AssessmentService {
  private readonly logger = new Logger(AssessmentService.name);

  constructor(
    private readonly repo: AssessmentRepository,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly aiBulkResolver?: AiBulkResolver,
    @Optional() private readonly questionBankRepo?: QuestionBankRepository,
  ) {}

  async listEligibleTargets(
    actor: AssessmentActor,
    query: ListEligibleTargetsQueryDto,
  ): Promise<EligibleTargetOptionDto[]> {
    return this.repo.findEligibleTargets(
      actor,
      query.branchId,
      query.classId,
      query.subjectId,
      query.academicSessionId,
    );
  }

  async createAssessment(
    actor: AssessmentActor,
    dto: CreateAssessmentDto,
    forwardHeaders: Record<string, string>,
  ): Promise<TeacherAssessmentDetailDto> {
    if (!dto.assessmentName.trim()) {
      throw new BadRequestException('Assessment title is required');
    }

    const deliveryMode = dto.deliveryMode ?? 'practice';
    const answerReleaseMode = dto.answerReleaseMode ?? 'hidden';
    const maxAttempts = dto.maxAttempts ?? 1;
    this.validateDeliverySettings({
      deliveryMode,
      answerReleaseMode,
      durationMinutes: dto.durationMinutes ?? null,
      startTime: dto.startTime ?? null,
      endTime: dto.endTime ?? null,
    });

    const targets = dto.targets ? normalizeTargets(dto.targets) : [];
    if (dto.publish && targets.length === 0) {
      throw new BadRequestException('At least one target section or batch is required to publish');
    }

    await this.repo.validateBranchClassSubject(actor, dto.branchId, dto.classId, dto.subjectId);
    const sessionId = await this.repo.resolveSessionId(actor.orgId, dto.academicSessionId);

    if (dto.publish) {
      await this.repo.validateTargetsForActor(
        actor,
        dto.branchId,
        dto.classId,
        dto.subjectId,
        sessionId,
        targets,
      );
    }

    const snapshots = await this.resolveAndNormalizeQuestions({
      actor,
      branchId: dto.branchId,
      classId: dto.classId,
      subjectId: dto.subjectId,
      deliveryMode,
      selections: dto.questions,
      forwardHeaders,
    });

    const totalMarks = this.computeAndValidateTotalMarks(
      deliveryMode,
      snapshots,
      dto.passingMarks ?? null,
    );

    const created = await this.repo.createAssessment({
      actor,
      branchId: dto.branchId,
      classId: dto.classId,
      subjectId: dto.subjectId,
      academicSessionId: sessionId,
      assessmentName: dto.assessmentName,
      description: dto.description?.trim() || null,
      deliveryMode,
      answerReleaseMode,
      totalMarks,
      passingMarks: deliveryMode === 'practice' ? null : (dto.passingMarks ?? null),
      durationMinutes: deliveryMode === 'test' ? (dto.durationMinutes ?? null) : null,
      startTime: deliveryMode === 'practice' ? null : (dto.startTime ?? null),
      endTime: deliveryMode === 'practice' ? null : (dto.endTime ?? null),
      maxAttempts: deliveryMode === 'practice' ? 1 : maxAttempts,
      snapshots,
      targets,
      publish: dto.publish,
    });

    if (dto.publish && created.status === 'published') {
      await this.notifyPublishedStudents(created, actor);
    }

    return created;
  }

  async listTeacherAssessments(
    actor: AssessmentActor,
    query: ListAssessmentsQueryDto,
  ): Promise<TeacherAssessmentPageDto> {
    return this.repo.findTeacherAssessmentsPage(actor, query);
  }

  async getTeacherAssessment(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.repo.findTeacherAssessmentById(actor, assessmentId);
  }

  async updateDraft(
    actor: AssessmentActor,
    assessmentId: string,
    dto: UpdateAssessmentDto,
    forwardHeaders: Record<string, string>,
  ): Promise<TeacherAssessmentDetailDto> {
    const existing = await this.repo.findDraftHeaderForUpdate(actor, assessmentId);
    if (existing.status !== 'draft') {
      throw new ConflictException('Published or closed assessments cannot be edited');
    }

    const nextDuration = dto.durationMinutes !== undefined ? dto.durationMinutes : existing.durationMinutes;
    const nextStart = dto.startTime !== undefined ? dto.startTime : existing.startTime;
    const nextEnd = dto.endTime !== undefined ? dto.endTime : existing.endTime;
    const nextReleaseMode = dto.answerReleaseMode ?? existing.answerReleaseMode;
    this.validateDeliverySettings({
      deliveryMode: existing.deliveryMode,
      answerReleaseMode: nextReleaseMode,
      durationMinutes: nextDuration,
      startTime: nextStart,
      endTime: nextEnd,
    });

    let snapshots: NormalizedQuestionSnapshot[] | undefined;
    let totalMarks: number | null | undefined;
    if (dto.questions) {
      snapshots = await this.resolveAndNormalizeQuestions({
        actor,
        branchId: existing.branchId,
        classId: existing.classId,
        subjectId: existing.subjectId,
        deliveryMode: existing.deliveryMode,
        selections: dto.questions,
        forwardHeaders,
      });
      totalMarks = this.computeAndValidateTotalMarks(
        existing.deliveryMode,
        snapshots,
        dto.passingMarks !== undefined ? dto.passingMarks : existing.passingMarks,
      );
    } else if (dto.passingMarks !== undefined && existing.totalMarks !== null && dto.passingMarks > existing.totalMarks) {
      throw new BadRequestException('Passing marks cannot exceed total marks');
    }

    return this.repo.updateDraft({
      actor,
      assessmentId,
      assessmentName: dto.assessmentName,
      description: dto.description !== undefined ? dto.description.trim() || null : undefined,
      answerReleaseMode: dto.answerReleaseMode,
      totalMarks,
      passingMarks: dto.passingMarks,
      durationMinutes: dto.durationMinutes,
      startTime: dto.startTime,
      endTime: dto.endTime,
      maxAttempts: dto.maxAttempts,
      snapshots,
    });
  }

  async publishAssessment(
    actor: AssessmentActor,
    assessmentId: string,
    dto: PublishAssessmentDto,
    forwardHeaders: Record<string, string>,
  ): Promise<TeacherAssessmentDetailDto> {
    const targets = normalizeTargets(dto.targets);
    if (targets.length === 0) {
      throw new BadRequestException('At least one target section or batch is required');
    }

    const existing = await this.repo.findDraftHeaderForUpdate(actor, assessmentId);
    if (existing.status === 'closed' || existing.status === 'archived') {
      throw new ConflictException('Closed or archived assessments cannot be published');
    }

    await this.repo.validateTargetsForActor(
      actor,
      existing.branchId,
      existing.classId,
      existing.subjectId,
      existing.academicSessionId,
      targets,
    );

    let freshSnapshots: NormalizedQuestionSnapshot[] | undefined;
    if (existing.status === 'draft') {
      if (existing.questions.length === 0) {
        throw new BadRequestException('Cannot publish an assessment with no questions');
      }
      freshSnapshots = await this.resolveAndNormalizeQuestions({
        actor,
        branchId: existing.branchId,
        classId: existing.classId,
        subjectId: existing.subjectId,
        deliveryMode: existing.deliveryMode,
        selections: existing.questions.map((q) => ({
          sourceType: q.sourceType,
          questionId: q.questionId,
          ...(q.marks !== null ? { marks: q.marks } : {}),
        })),
        forwardHeaders,
      });
    }

    const { detail, newlyPublished } = await this.repo.publishAssessment({
      actor,
      assessmentId,
      targets,
      answerReleaseMode: dto.answerReleaseMode,
      snapshots: freshSnapshots,
    });

    if (newlyPublished) {
      await this.notifyPublishedStudents(detail, actor);
    }

    return detail;
  }

  async releaseAnswers(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.repo.releaseAnswers(actor, assessmentId);
  }

  async closeAssessment(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<TeacherAssessmentDetailDto> {
    return this.repo.closeAssessment(actor, assessmentId);
  }

  async listStudentAssessments(
    actor: AssessmentActor,
    query: ListStudentAssessmentsQueryDto,
  ): Promise<StudentAssessmentPageDto> {
    return this.repo.findStudentAssessmentsPage(actor, query);
  }

  async getStudentAssessment(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<StudentAssessmentDetailDto> {
    return this.repo.findStudentAssessmentById(actor, assessmentId);
  }

  private validateDeliverySettings(params: {
    deliveryMode: DeliveryMode;
    answerReleaseMode: AnswerReleaseMode;
    durationMinutes: number | null;
    startTime: string | null;
    endTime: string | null;
  }): void {
    const { deliveryMode, answerReleaseMode, durationMinutes, startTime, endTime } = params;
    if (deliveryMode === 'test') {
      if (!durationMinutes || durationMinutes <= 0) {
        throw new BadRequestException('Timed tests require a positive duration in minutes');
      }
      if (answerReleaseMode === 'immediate') {
        throw new BadRequestException('Timed tests cannot release answers immediately before closure');
      }
    }
    if (startTime && endTime) {
      const startMs = Date.parse(startTime);
      const endMs = Date.parse(endTime);
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
        throw new BadRequestException('Start time must be earlier than end time');
      }
    }
  }

  private computeAndValidateTotalMarks(
    deliveryMode: DeliveryMode,
    snapshots: NormalizedQuestionSnapshot[],
    passingMarks: number | null,
  ): number | null {
    if (deliveryMode === 'practice') {
      return null;
    }
    let total = 0;
    for (const s of snapshots) {
      if (s.marks === null || s.marks <= 0) {
        throw new BadRequestException('Every question in a graded assignment or test must have positive marks');
      }
      total += s.marks;
    }
    total = Math.round(total * 100) / 100;
    if (passingMarks !== null && (passingMarks < 0 || passingMarks > total)) {
      throw new BadRequestException('Passing marks must be between 0 and total marks');
    }
    return total;
  }

  private async resolveAndNormalizeQuestions(params: {
    actor: AssessmentActor;
    branchId: string;
    classId: string;
    subjectId: string;
    deliveryMode: DeliveryMode;
    selections: AssessmentQuestionSelectionDto[];
    forwardHeaders: Record<string, string>;
  }): Promise<NormalizedQuestionSnapshot[]> {
    const { actor, branchId, classId, subjectId, deliveryMode, selections, forwardHeaders } = params;

    const seen = new Set<string>();
    for (const sel of selections) {
      const key = `${sel.sourceType}:${sel.questionId}`;
      if (seen.has(key)) {
        throw new BadRequestException('Duplicate question IDs in selection');
      }
      seen.add(key);
    }

    const aiIds = selections.filter((s) => s.sourceType === 'ai').map((s) => s.questionId);
    const bankIds = selections.filter((s) => s.sourceType === 'bank').map((s) => s.questionId);

    let aiById = new Map<string, ResolvedAiQuestion>();
    if (aiIds.length > 0) {
      const allowedDocumentIds = await this.repo.findAllowedAiDocumentIds(
        actor.orgId,
        branchId,
        classId,
        subjectId,
        actor.uid,
      );
      const resolvedAi = this.aiBulkResolver
        ? await this.aiBulkResolver.resolveQuestions({
            questionIds: aiIds,
            allowedDocumentIds,
            forwardHeaders,
          })
        : await this.fetchAiBulkQuestions(aiIds, allowedDocumentIds, forwardHeaders);

      if (resolvedAi.length !== aiIds.length) {
        throw new BadRequestException('One or more selected AI questions could not be resolved');
      }
      aiById = new Map(resolvedAi.map((q) => [q.id, q]));
    }

    let bankById = new Map<string, Awaited<ReturnType<QuestionBankRepository['findActiveByIds']>>[number]>();
    if (bankIds.length > 0) {
      if (!this.questionBankRepo) {
        throw new BadRequestException('Question bank repository is unavailable');
      }
      const resolvedBank = await this.questionBankRepo.findActiveByIds(actor.orgId, bankIds, branchId);
      if (resolvedBank.length !== bankIds.length) {
        throw new BadRequestException('One or more selected bank questions could not be found');
      }
      bankById = new Map(resolvedBank.map((q) => [q.id, q]));
    }

    return selections.map((sel, index) => {
      if (sel.sourceType === 'bank') {
        const b = bankById.get(sel.questionId);
        if (!b) {
          throw new BadRequestException(`Bank question ${sel.questionId} could not be resolved`);
        }
        const marks = deliveryMode === 'practice' ? null : (sel.marks ?? b.defaultMarks);
        if (deliveryMode !== 'practice' && (!marks || marks <= 0)) {
          throw new BadRequestException(`Question ${b.id} must have positive marks`);
        }
        return this.buildSnapshot({
          sourceType: 'bank',
          questionId: b.id,
          questionText: b.questionText,
          questionTypeLabel: b.questionType,
          options: b.options,
          correctOptions: b.correctOptions,
          answer: b.correctAnswer,
          explanation: b.explanation,
          updatedAt: b.updatedAt,
          sequenceNumber: index + 1,
          marks,
        });
      }

      const q = aiById.get(sel.questionId);
      if (!q) {
        throw new BadRequestException(`Question ${sel.questionId} could not be resolved`);
      }
      if (q.verificationStatus !== 1) {
        throw new BadRequestException(`Question ${sel.questionId} is not verified`);
      }
      if (sel.sourceUpdatedAt) {
        const expectedTime = Date.parse(sel.sourceUpdatedAt);
        const actualTime = Date.parse(q.updatedAt);
        if (!Number.isNaN(expectedTime) && !Number.isNaN(actualTime) && expectedTime !== actualTime) {
          throw new ConflictException(
            'One or more selected questions were modified after selection. Please refresh and review them before sharing.',
          );
        }
      }

      const marks = deliveryMode === 'practice' ? null : (sel.marks ?? null);
      if (deliveryMode !== 'practice' && (!marks || marks <= 0)) {
        throw new BadRequestException(`Question ${q.id} must have positive marks`);
      }

      return this.buildSnapshot({
        sourceType: 'ai',
        questionId: q.id,
        questionText: q.question,
        questionTypeLabel: q.questionType,
        options: q.options,
        correctOptions: q.correctOptions,
        answer: q.answer,
        explanation: q.explanation,
        updatedAt: q.updatedAt,
        sequenceNumber: index + 1,
        marks,
      });
    });
  }

  private buildSnapshot(params: {
    sourceType: 'ai' | 'bank';
    questionId: string;
    questionText: string;
    questionTypeLabel: string;
    options: string[] | null;
    correctOptions: string[];
    answer: string;
    explanation: string | null;
    updatedAt: string;
    sequenceNumber: number;
    marks: number | null;
  }): NormalizedQuestionSnapshot {
    const mappedType = AI_QUESTION_TYPE_MAP[params.questionTypeLabel];
    if (!mappedType) {
      throw new BadRequestException(`Unsupported question type: ${params.questionTypeLabel}`);
    }

    let optionsSnapshot: SnapshotOption[] | null = null;
    let correctOptionIds: string[] | undefined;

    if (
      mappedType === AssessmentQuestionTypeCode.MCQ ||
      mappedType === AssessmentQuestionTypeCode.MULTIPLE_SELECT
    ) {
      if (!Array.isArray(params.options) || params.options.length < 2) {
        throw new BadRequestException(`Question ${params.questionId} is missing valid options`);
      }
      optionsSnapshot = params.options.map((text, optIdx) => ({
        id: `opt_${optIdx + 1}`,
        text,
      }));
      const optionTextToId = new Map(optionsSnapshot.map((o) => [o.text, o.id]));
      correctOptionIds = (params.correctOptions ?? [])
        .map((optText) => optionTextToId.get(optText))
        .filter((id): id is string => Boolean(id));

      if (
        correctOptionIds.length === 0 ||
        (mappedType === AssessmentQuestionTypeCode.MCQ && correctOptionIds.length !== 1)
      ) {
        throw new BadRequestException(`Question ${params.questionId} has an invalid answer key`);
      }
    }

    return {
      sourceType: params.sourceType,
      questionId: params.questionId,
      questionTextSnapshot: params.questionText,
      questionType: mappedType,
      optionsSnapshot,
      correctAnswerSnapshot: {
        ...(correctOptionIds ? { correctOptionIds } : {}),
        answerText: params.answer,
      },
      explanationSnapshot: params.explanation ?? null,
      sourceUpdatedAt: params.updatedAt,
      sequenceNumber: params.sequenceNumber,
      marks: params.marks,
    };
  }

  private async fetchAiBulkQuestions(
    questionIds: string[],
    allowedDocumentIds: string[],
    forwardHeaders: Record<string, string>,
  ): Promise<ResolvedAiQuestion[]> {
    const aiServiceUrl = process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:3004';
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...forwardHeaders,
    };
    if (process.env.AI_INTERNAL_TOKEN) {
      headers['x-internal-token'] = process.env.AI_INTERNAL_TOKEN;
    }

    let response: Response;
    try {
      response = await fetch(new URL('internal/questions/bulk', aiServiceUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({ questionIds, allowedDocumentIds }),
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      this.logger.error('Failed to reach AI service for bulk question resolution', error);
      throw new ServiceUnavailableException('AI question service is temporarily unavailable');
    }

    if (!response.ok) {
      let message = 'Selected AI questions could not be verified';
      try {
        const body = (await response.json()) as { message?: string | string[] };
        if (Array.isArray(body.message)) message = body.message.join(', ');
        else if (typeof body.message === 'string') message = body.message;
      } catch {
        // Ignore parse failure
      }
      if (response.status === 400) throw new BadRequestException(message);
      if (response.status === 403) throw new ForbiddenException(message);
      if (response.status === 401 || response.status === 503) {
        throw new ServiceUnavailableException(message);
      }
      throw new HttpException(message, response.status);
    }

    const payload = (await response.json()) as { questions?: ResolvedAiQuestion[] };
    if (!Array.isArray(payload.questions)) {
      throw new ServiceUnavailableException('Invalid response from AI question service');
    }
    return payload.questions;
  }

  private async notifyPublishedStudents(
    assessment: TeacherAssessmentDetailDto,
    actor: AssessmentActor,
  ): Promise<void> {
    if (!this.notificationsService) return;
    try {
      const recipientUserIds = await this.repo.findEligibleStudentUserIds(assessment.id);
      if (recipientUserIds.length === 0) return;

      const teacherName = assessment.createdByName?.trim() || 'Your teacher';
      const firstTarget = assessment.targets[0];
      const isPractice = assessment.deliveryMode === 'practice';
      const linkParams = new URLSearchParams(
        isPractice
          ? {
              tab: 'question-material',
              subtab: 'practice',
              assessmentId: assessment.id,
              subjectId: assessment.subjectId,
            }
          : {
              tab: 'assessments',
              assessmentId: assessment.id,
              subjectId: assessment.subjectId,
            },
      );
      if (firstTarget && assessment.targets.length === 1) {
        linkParams.set('groupType', firstTarget.groupType);
        linkParams.set('groupId', firstTarget.groupId);
      }

      await this.notificationsService.triggerInAppEvent({
        orgId: actor.orgId,
        eventCode: NotificationEventCode.PRACTICE_SET_SHARED,
        notificationType: NotificationRecordType.ACADEMIC,
        title: isPractice
          ? `New Practice Set: ${assessment.assessmentName}`
          : `New Assessment: ${assessment.assessmentName}`,
        message: isPractice
          ? `${teacherName} shared ${assessment.questionCount} practice question${assessment.questionCount === 1 ? '' : 's'}.`
          : `${teacherName} assigned ${assessment.questionCount} question${assessment.questionCount === 1 ? '' : 's'}.`,
        recipientUserIds,
        excludeUserIds: [actor.uid],
        data: {
          assessmentId: assessment.id,
          branchId: assessment.branchId,
          classId: assessment.classId,
          subjectId: assessment.subjectId,
          link: `/my-classes?${linkParams.toString()}`,
        },
        idempotencyKey: `assessment-publish:${assessment.id}`,
      });
    } catch (error) {
      this.logger.warn(`Failed to send assessment publish notification for ${assessment.id}: ${String(error)}`);
    }
  }
}
