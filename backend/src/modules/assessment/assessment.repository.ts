import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Knex } from 'knex';
import knexConnection from '../../db/connector/knex';
import {
  ASSESSMENT_STATUS_TO_CODE,
  AssessmentStatusCode,
  AssessmentTargetStatusCode,
  AssessmentTypeCode,
  CODE_TO_ASSESSMENT_STATUS,
  CODE_TO_ATTEMPT_STATUS,
  CODE_TO_TARGET_STATUS,
  QUESTION_TYPE_CODE_TO_LABEL,
  type AnswerReleaseMode,
  type AssessmentActor,
  type AssessmentStatus,
  type AttemptStatus,
  type CorrectAnswerSnapshot,
  type DeliveryMode,
  type NormalizedQuestionSnapshot,
  type SnapshotOption,
} from './assessment.constants';
import type {
  AssessmentTargetInputDto,
  AssessmentTargetViewDto,
  EligibleTargetOptionDto,
  ListAssessmentsQueryDto,
  ListStudentAssessmentsQueryDto,
  StudentAssessmentDetailDto,
  StudentAssessmentListItemDto,
  StudentAssessmentPageDto,
  StudentPracticeQuestionDto,
  TeacherAssessmentDetailDto,
  TeacherAssessmentListItemDto,
  TeacherAssessmentPageDto,
  TeacherAssessmentQuestionDto,
} from './dtos/assessment.dto';

export interface NormalizedTarget {
  groupType: 'sections' | 'batches';
  groupId: string;
}

interface AssessmentHeaderRow {
  id: string;
  internal_id: string;
  org_id: string;
  branch_id: string;
  academic_session_id: string;
  class_id: string;
  subject_id: string;
  assessment_name: string;
  assessment_type: number;
  delivery_mode: DeliveryMode;
  description: string | null;
  total_marks: string | number | null;
  passing_marks: string | number | null;
  duration_minutes: number | null;
  start_time: Date | string | null;
  end_time: Date | string | null;
  max_attempts: number;
  status: number;
  answer_release_mode: AnswerReleaseMode;
  published_at: Date | string | null;
  results_released_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  created_by: string;
  first_name?: string | null;
  last_name?: string | null;
}

interface TargetRow {
  id: string;
  assessment_id: string;
  section_id: string | null;
  batch_id: string | null;
  section_code?: string | null;
  batch_name?: string | null;
  batch_code?: string | null;
  status: number;
  assigned_at: Date | string;
}

interface QuestionSnapshotRow {
  id: string;
  assessment_id: string;
  source_type: 'ai' | 'bank';
  question_id: string;
  question_text_snapshot: string;
  question_type: number;
  options_snapshot: SnapshotOption[] | string | null;
  correct_answer_snapshot: CorrectAnswerSnapshot | string | null;
  explanation_snapshot: string | null;
  source_updated_at: Date | string | null;
  sequence_number: number;
  marks: string | number | null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function formatPersonName(firstName?: string | null, lastName?: string | null): string | null {
  const full = `${firstName ?? ''} ${lastName ?? ''}`.trim();
  return full.length > 0 ? full : null;
}

function parseJsonValue<T>(value: T | string | null | undefined, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value;
}

export function normalizeTargets(targets: AssessmentTargetInputDto[]): NormalizedTarget[] {
  const seen = new Set<string>();
  const normalized: NormalizedTarget[] = [];
  for (const t of targets) {
    const hasSection = Boolean(t.sectionId);
    const hasBatch = Boolean(t.batchId);
    if (hasSection === hasBatch) {
      throw new BadRequestException('Each target must specify exactly one of sectionId or batchId');
    }
    const groupType = hasSection ? 'sections' : 'batches';
    const groupId = (hasSection ? t.sectionId : t.batchId)!;
    const key = `${groupType}:${groupId}`;
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push({ groupType, groupId });
    }
  }
  return normalized;
}

@Injectable()
export class AssessmentRepository {
  async resolveSessionId(
    orgId: string,
    requestedSessionId?: string,
    trx?: Knex.Transaction,
  ): Promise<string> {
    const db = trx ?? knexConnection;
    if (requestedSessionId) {
      const session = await db('academic_sessions_table')
        .where({ id: requestedSessionId, org_id: orgId })
        .first<{ id: string; status: number }>('id', 'status');
      if (!session) {
        throw new NotFoundException('Academic session not found in this organisation');
      }
      if (session.status !== 1) {
        throw new BadRequestException('Selected academic session is not active');
      }
      return session.id;
    }

    const activeSession = await db('academic_sessions_table')
      .where({ org_id: orgId, status: 1 })
      .orderBy('start_date', 'desc')
      .first<{ id: string }>('id');
    if (!activeSession) {
      throw new NotFoundException('No active academic session found');
    }
    return activeSession.id;
  }

  async validateBranchClassSubject(
    actor: AssessmentActor,
    branchId: string,
    classId: string,
    subjectId: string,
    trx?: Knex.Transaction,
  ): Promise<void> {
    if (actor.branchId && actor.branchId !== branchId) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }
    const db = trx ?? knexConnection;
    const [branchClass, subject] = await Promise.all([
      db('branch_classes_table')
        .where({ org_id: actor.orgId, branch_id: branchId, class_id: classId })
        .first<{ id: string }>('id'),
      db('subjects_table')
        .where({ id: subjectId, organisation_id: actor.orgId, status: 1 })
        .first<{ id: string }>('id'),
    ]);
    if (!branchClass) {
      throw new NotFoundException('Class not found in this branch');
    }
    if (!subject) {
      throw new NotFoundException('Subject not found in this organisation');
    }
  }

  async validateTargetsForActor(
    actor: AssessmentActor,
    branchId: string,
    classId: string,
    subjectId: string,
    academicSessionId: string,
    targets: NormalizedTarget[],
    trx?: Knex.Transaction,
  ): Promise<void> {
    if (targets.length === 0) {
      throw new BadRequestException('At least one target section or batch is required');
    }
    const db = trx ?? knexConnection;
    const isTeacherRole = actor.role === 'teacher';
    const sectionIds = [...new Set(targets.filter((t) => t.groupType === 'sections').map((t) => t.groupId))];
    const batchIds = [...new Set(targets.filter((t) => t.groupType === 'batches').map((t) => t.groupId))];

    const [foundSections, foundBatches] = await Promise.all([
      sectionIds.length > 0
        ? db('sections_table as g')
            .join('classes as c', 'c.id', 'g.class_id')
            .where({
              'g.branch_id': branchId,
              'g.class_id': classId,
              'c.org_id': actor.orgId,
              'g.status': 1,
            })
            .whereIn('g.id', sectionIds)
            .select<{ id: string }[]>('g.id')
        : Promise.resolve([]),
      batchIds.length > 0
        ? db('batches_table as g')
            .where({
              'g.org_id': actor.orgId,
              'g.branch_id': branchId,
              'g.class_id': classId,
              'g.academic_session_id': academicSessionId,
              'g.status': 1,
            })
            .whereIn('g.id', batchIds)
            .select<{ id: string }[]>('g.id')
        : Promise.resolve([]),
    ]);

    if (foundSections.length !== sectionIds.length || foundBatches.length !== batchIds.length) {
      throw new NotFoundException('Target section or batch not found in this class and session');
    }

    const [mappedSections, mappedBatches] = await Promise.all([
      sectionIds.length > 0
        ? db('section_subjects_table')
            .where({ subject_id: subjectId, academic_session_id: academicSessionId })
            .whereIn('section_id', sectionIds)
            .modify((q) => {
              if (isTeacherRole) q.andWhere('teacher_user_id', actor.uid);
            })
            .distinct<{ group_id: string }[]>('section_id as group_id')
        : Promise.resolve([]),
      batchIds.length > 0
        ? db('batch_subjects_table')
            .where({ subject_id: subjectId, academic_session_id: academicSessionId })
            .whereIn('batch_id', batchIds)
            .modify((q) => {
              if (isTeacherRole) q.andWhere('teacher_user_id', actor.uid);
            })
            .distinct<{ group_id: string }[]>('batch_id as group_id')
        : Promise.resolve([]),
    ]);

    if (mappedSections.length !== sectionIds.length || mappedBatches.length !== batchIds.length) {
      throw new ForbiddenException(
        isTeacherRole
          ? 'You are not assigned to teach this subject in one or more selected groups'
          : 'Subject is not mapped to one or more selected groups for this session',
      );
    }
  }

  async findEligibleTargets(
    actor: AssessmentActor,
    branchId: string,
    classId: string,
    subjectId: string,
    requestedSessionId?: string,
  ): Promise<EligibleTargetOptionDto[]> {
    await this.validateBranchClassSubject(actor, branchId, classId, subjectId);
    const sessionId = await this.resolveSessionId(actor.orgId, requestedSessionId);
    const isTeacher = actor.role === 'teacher';

    const sectionQuery = knexConnection('section_subjects_table as ss')
      .join('sections_table as s', 's.id', 'ss.section_id')
      .join('classes as c', 'c.id', 's.class_id')
      .where({
        's.branch_id': branchId,
        's.class_id': classId,
        'c.org_id': actor.orgId,
        's.status': 1,
        'ss.subject_id': subjectId,
        'ss.academic_session_id': sessionId,
      })
      .select<{ id: string; section_code: string }[]>('s.id', 's.section_code')
      .orderBy('s.section_code', 'asc');

    const batchQuery = knexConnection('batch_subjects_table as bs')
      .join('batches_table as b', 'b.id', 'bs.batch_id')
      .where({
        'b.org_id': actor.orgId,
        'b.branch_id': branchId,
        'b.class_id': classId,
        'b.academic_session_id': sessionId,
        'b.status': 1,
        'bs.subject_id': subjectId,
        'bs.academic_session_id': sessionId,
      })
      .select<{ id: string; batch_name: string | null; batch_code: string }[]>(
        'b.id',
        'b.batch_name',
        'b.batch_code',
      )
      .orderBy('b.batch_code', 'asc');

    if (isTeacher) {
      sectionQuery.andWhere('ss.teacher_user_id', actor.uid);
      batchQuery.andWhere('bs.teacher_user_id', actor.uid);
    }

    const [sections, batches] = await Promise.all([sectionQuery, batchQuery]);

    return [
      ...sections.map((s) => ({
        groupType: 'sections' as const,
        groupId: s.id,
        groupName: s.section_code,
        academicSessionId: sessionId,
      })),
      ...batches.map((b) => ({
        groupType: 'batches' as const,
        groupId: b.id,
        groupName: b.batch_name?.trim() || b.batch_code,
        academicSessionId: sessionId,
      })),
    ];
  }

  async findAllowedAiDocumentIds(
    orgId: string,
    branchId: string,
    classId: string,
    subjectId: string,
    actorUid: string,
  ): Promise<string[]> {
    const rows = await knexConnection('study_material_table')
      .where({
        org_id: orgId,
        branch_id: branchId,
        class_id: classId,
        subject_id: subjectId,
      })
      .whereNotNull('ai_document_id')
      .andWhere(function applyVisibility() {
        this.where('teacher_user_id', actorUid).orWhere('is_active', true);
      })
      .distinct<{ ai_document_id: string }[]>('ai_document_id');

    return rows.map((r) => r.ai_document_id).filter(Boolean);
  }

  async createAssessment(params: {
    actor: AssessmentActor;
    branchId: string;
    classId: string;
    subjectId: string;
    academicSessionId: string;
    assessmentName: string;
    description: string | null;
    deliveryMode: DeliveryMode;
    answerReleaseMode: AnswerReleaseMode;
    totalMarks: number | null;
    passingMarks: number | null;
    durationMinutes: number | null;
    startTime: string | null;
    endTime: string | null;
    maxAttempts: number;
    snapshots: NormalizedQuestionSnapshot[];
    targets?: NormalizedTarget[];
    publish?: boolean;
  }): Promise<TeacherAssessmentDetailDto> {
    const {
      actor,
      branchId,
      classId,
      subjectId,
      academicSessionId,
      assessmentName,
      description,
      deliveryMode,
      answerReleaseMode,
      totalMarks,
      passingMarks,
      durationMinutes,
      startTime,
      endTime,
      maxAttempts,
      snapshots,
      targets,
      publish,
    } = params;

    const shouldPublish = Boolean(publish);
    const assessmentId = randomUUID();
    const prefix = deliveryMode === 'test' ? 'TST' : deliveryMode === 'assignment' ? 'ASG' : 'PRC';
    const internalId = `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${assessmentId.slice(0, 6).toUpperCase()}`;
    const assessmentType =
      deliveryMode === 'test'
        ? AssessmentTypeCode.CHAPTER_TEST
        : deliveryMode === 'assignment'
          ? AssessmentTypeCode.ASSIGNMENT
          : AssessmentTypeCode.PRACTICE_SET;

    await knexConnection.transaction(async (trx) => {
      if (shouldPublish || targets?.length) {
        await this.validateTargetsForActor(
          actor,
          branchId,
          classId,
          subjectId,
          academicSessionId,
          targets ?? [],
          trx,
        );
      }

      await trx('assessments_table').insert({
        id: assessmentId,
        internal_id: internalId,
        org_id: actor.orgId,
        branch_id: branchId,
        academic_session_id: academicSessionId,
        class_id: classId,
        subject_id: subjectId,
        assessment_name: assessmentName.trim(),
        assessment_type: assessmentType,
        delivery_mode: deliveryMode,
        description,
        total_marks: totalMarks,
        passing_marks: passingMarks,
        duration_minutes: durationMinutes,
        start_time: startTime,
        end_time: endTime,
        max_attempts: maxAttempts,
        status: shouldPublish ? AssessmentStatusCode.PUBLISHED : AssessmentStatusCode.DRAFT,
        answer_release_mode: answerReleaseMode,
        published_at: shouldPublish ? trx.fn.now() : null,
        results_released_at: shouldPublish && answerReleaseMode === 'immediate' ? trx.fn.now() : null,
        created_by: actor.uid,
      });

      await this.insertQuestionSnapshots(trx, assessmentId, snapshots);

      if (targets && targets.length > 0) {
        await this.insertTargets(trx, assessmentId, actor.uid, targets);
      }
    });

    return this.findTeacherAssessmentById(actor, assessmentId);
  }

  async findDraftHeaderForUpdate(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<{
    id: string;
    branchId: string;
    classId: string;
    subjectId: string;
    academicSessionId: string;
    deliveryMode: DeliveryMode;
    totalMarks: number | null;
    passingMarks: number | null;
    durationMinutes: number | null;
    startTime: string | null;
    endTime: string | null;
    maxAttempts: number;
    status: AssessmentStatus;
    answerReleaseMode: AnswerReleaseMode;
    questions: Array<{ sourceType: 'ai' | 'bank'; questionId: string; marks: number | null }>;
  }> {
    const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId, knexConnection, true);
    const questions = await knexConnection('assessment_questions_table')
      .where({ assessment_id: assessmentId })
      .orderBy('sequence_number', 'asc')
      .select<{ source_type: 'ai' | 'bank'; question_id: string; marks: string | number | null }[]>(
        'source_type',
        'question_id',
        'marks',
      );

    return {
      id: header.id,
      branchId: header.branch_id,
      classId: header.class_id,
      subjectId: header.subject_id,
      academicSessionId: header.academic_session_id,
      deliveryMode: header.delivery_mode,
      totalMarks: header.total_marks !== null ? Number(header.total_marks) : null,
      passingMarks: header.passing_marks !== null ? Number(header.passing_marks) : null,
      durationMinutes: header.duration_minutes ?? null,
      startTime: toIso(header.start_time),
      endTime: toIso(header.end_time),
      maxAttempts: header.max_attempts ?? 1,
      status: CODE_TO_ASSESSMENT_STATUS[header.status] ?? 'draft',
      answerReleaseMode: header.answer_release_mode,
      questions: questions.map((q) => ({
        sourceType: q.source_type,
        questionId: q.question_id,
        marks: q.marks !== null ? Number(q.marks) : null,
      })),
    };
  }

  async updateDraft(params: {
    actor: AssessmentActor;
    assessmentId: string;
    assessmentName?: string;
    description?: string | null;
    answerReleaseMode?: AnswerReleaseMode;
    totalMarks?: number | null;
    passingMarks?: number | null;
    durationMinutes?: number | null;
    startTime?: string | null;
    endTime?: string | null;
    maxAttempts?: number;
    snapshots?: NormalizedQuestionSnapshot[];
  }): Promise<TeacherAssessmentDetailDto> {
    const {
      actor,
      assessmentId,
      assessmentName,
      description,
      answerReleaseMode,
      totalMarks,
      passingMarks,
      durationMinutes,
      startTime,
      endTime,
      maxAttempts,
      snapshots,
    } = params;

    await knexConnection.transaction(async (trx) => {
      const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId, trx, true, true);
      if (header.status !== AssessmentStatusCode.DRAFT) {
        throw new ConflictException('Published or closed assessments cannot be edited');
      }

      const updates: Record<string, unknown> = { updated_at: trx.fn.now() };
      if (assessmentName !== undefined) updates.assessment_name = assessmentName.trim();
      if (description !== undefined) updates.description = description;
      if (answerReleaseMode !== undefined) updates.answer_release_mode = answerReleaseMode;
      if (totalMarks !== undefined) updates.total_marks = totalMarks;
      if (passingMarks !== undefined) updates.passing_marks = passingMarks;
      if (durationMinutes !== undefined) updates.duration_minutes = durationMinutes;
      if (startTime !== undefined) updates.start_time = startTime;
      if (endTime !== undefined) updates.end_time = endTime;
      if (maxAttempts !== undefined) updates.max_attempts = maxAttempts;

      await trx('assessments_table').where({ id: assessmentId }).update(updates);

      if (snapshots) {
        await trx('assessment_questions_table').where({ assessment_id: assessmentId }).del();
        await this.insertQuestionSnapshots(trx, assessmentId, snapshots);
      }
    });

    return this.findTeacherAssessmentById(actor, assessmentId);
  }

  async publishAssessment(params: {
    actor: AssessmentActor;
    assessmentId: string;
    targets: NormalizedTarget[];
    answerReleaseMode?: AnswerReleaseMode;
    snapshots?: NormalizedQuestionSnapshot[];
  }): Promise<{ detail: TeacherAssessmentDetailDto; newlyPublished: boolean }> {
    const { actor, assessmentId, targets, answerReleaseMode, snapshots } = params;
    let newlyPublished = false;

    await knexConnection.transaction(async (trx) => {
      const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId, trx, true, true);

      if (header.status === AssessmentStatusCode.CLOSED || header.status === AssessmentStatusCode.ARCHIVED) {
        throw new ConflictException('Closed or archived assessments cannot be published');
      }

      await this.validateTargetsForActor(
        actor,
        header.branch_id,
        header.class_id,
        header.subject_id,
        header.academic_session_id,
        targets,
        trx,
      );

      if (header.status === AssessmentStatusCode.PUBLISHED) {
        const existingTargets = await trx('assessment_targets_table')
          .where({ assessment_id: assessmentId, status: AssessmentTargetStatusCode.ACTIVE })
          .select<{ section_id: string | null; batch_id: string | null }[]>('section_id', 'batch_id');
        const existingSet = new Set(
          existingTargets.map((t) => (t.section_id ? `sections:${t.section_id}` : `batches:${t.batch_id}`)),
        );
        const requestedSet = new Set(targets.map((t) => `${t.groupType}:${t.groupId}`));
        const sameTargets =
          existingSet.size === requestedSet.size && [...requestedSet].every((k) => existingSet.has(k));
        if (sameTargets) {
          return;
        }
        throw new ConflictException('Assessment is already published with different targets');
      }

      if (snapshots && snapshots.length > 0) {
        await trx('assessment_questions_table').where({ assessment_id: assessmentId }).del();
        await this.insertQuestionSnapshots(trx, assessmentId, snapshots);
      }

      const nextReleaseMode = answerReleaseMode ?? header.answer_release_mode;
      await trx('assessments_table')
        .where({ id: assessmentId })
        .update({
          status: AssessmentStatusCode.PUBLISHED,
          answer_release_mode: nextReleaseMode,
          published_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          results_released_at: nextReleaseMode === 'immediate' ? trx.fn.now() : null,
        });

      await trx('assessment_targets_table').where({ assessment_id: assessmentId }).del();
      await this.insertTargets(trx, assessmentId, actor.uid, targets);
      newlyPublished = true;
    });

    return {
      detail: await this.findTeacherAssessmentById(actor, assessmentId),
      newlyPublished,
    };
  }

  async releaseAnswers(actor: AssessmentActor, assessmentId: string): Promise<TeacherAssessmentDetailDto> {
    await knexConnection.transaction(async (trx) => {
      const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId, trx, true, true);
      if (header.delivery_mode === 'test' && header.status !== AssessmentStatusCode.CLOSED) {
        throw new ConflictException('Close the test before releasing answers and results');
      }
      if (header.status !== AssessmentStatusCode.PUBLISHED && header.status !== AssessmentStatusCode.CLOSED) {
        throw new ConflictException('Answers can only be released for published or closed assessments');
      }
      if (header.answer_release_mode === 'immediate' || header.results_released_at) {
        return;
      }
      await trx('assessments_table')
        .where({ id: assessmentId })
        .update({
          answer_release_mode: 'manual',
          results_released_at: trx.fn.now(),
          updated_at: trx.fn.now(),
        });
    });

    return this.findTeacherAssessmentById(actor, assessmentId);
  }

  async closeAssessment(actor: AssessmentActor, assessmentId: string): Promise<TeacherAssessmentDetailDto> {
    await knexConnection.transaction(async (trx) => {
      const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId, trx, true, true);
      if (header.status === AssessmentStatusCode.CLOSED || header.status === AssessmentStatusCode.ARCHIVED) {
        return;
      }
      await trx('assessments_table')
        .where({ id: assessmentId })
        .update({
          status: AssessmentStatusCode.CLOSED,
          updated_at: trx.fn.now(),
        });
    });

    return this.findTeacherAssessmentById(actor, assessmentId);
  }

  async findTeacherAssessmentsPage(
    actor: AssessmentActor,
    query: ListAssessmentsQueryDto,
  ): Promise<TeacherAssessmentPageDto> {
    const pageSize = query.pageSize ?? 20;
    const base = knexConnection('assessments_table as a')
      .leftJoin('users_table as u', 'u.id', 'a.created_by')
      .where('a.org_id', actor.orgId);

    if (actor.branchId) {
      base.andWhere('a.branch_id', actor.branchId);
    } else if (query.branchId) {
      base.andWhere('a.branch_id', query.branchId);
    }
    if (query.classId) base.andWhere('a.class_id', query.classId);
    if (query.subjectId) base.andWhere('a.subject_id', query.subjectId);
    if (query.academicSessionId) base.andWhere('a.academic_session_id', query.academicSessionId);
    if (query.category) {
      base.where('a.delivery_mode', query.category === 'practice' ? '=' : '!=', 'practice');
    }
    if (query.deliveryMode) base.andWhere('a.delivery_mode', query.deliveryMode);
    if (query.status) base.andWhere('a.status', ASSESSMENT_STATUS_TO_CODE[query.status]);

    if (query.groupType && query.groupId) {
      const groupCol = query.groupType === 'sections' ? 'section_id' : 'batch_id';
      base.whereExists(function filterTarget() {
        this.select(1)
          .from('assessment_targets_table as t')
          .whereRaw('t.assessment_id = a.id')
          .andWhere(`t.${groupCol}`, query.groupId)
          .andWhere('t.status', AssessmentTargetStatusCode.ACTIVE);
      });
    }

    if (actor.role === 'teacher') {
      base.andWhere(function scopeTeacher() {
        this.where('a.created_by', actor.uid).orWhereExists(function assignedTarget() {
          this.select(1)
            .from('assessment_targets_table as t')
            .whereRaw('t.assessment_id = a.id')
            .andWhere('t.status', AssessmentTargetStatusCode.ACTIVE)
            .andWhere(function matchGroup() {
              this.whereExists(function secMap() {
                this.select(knexConnection.raw('1'))
                  .from('section_subjects_table as ss')
                  .whereRaw('ss.section_id = t.section_id')
                  .whereRaw('ss.subject_id = a.subject_id')
                  .whereRaw('ss.academic_session_id = a.academic_session_id')
                  .andWhere('ss.teacher_user_id', actor.uid);
              }).orWhereExists(function batchMap() {
                this.select(knexConnection.raw('1'))
                  .from('batch_subjects_table as bs')
                  .whereRaw('bs.batch_id = t.batch_id')
                  .whereRaw('bs.subject_id = a.subject_id')
                  .whereRaw('bs.academic_session_id = a.academic_session_id')
                  .andWhere('bs.teacher_user_id', actor.uid);
              });
            });
        });
      });
    }

    const countRow = await base.clone().count<{ total: string | number }>('a.id as total').first();
    const total = Number(countRow?.total ?? 0);
    const page = total === 0 ? 1 : Math.min(query.page ?? 1, Math.ceil(total / pageSize));

    const headers = await base
      .clone()
      .select<AssessmentHeaderRow[]>(
        'a.id',
        'a.internal_id',
        'a.org_id',
        'a.branch_id',
        'a.academic_session_id',
        'a.class_id',
        'a.subject_id',
        'a.assessment_name',
        'a.assessment_type',
        'a.delivery_mode',
        'a.description',
        'a.total_marks',
        'a.passing_marks',
        'a.duration_minutes',
        'a.start_time',
        'a.end_time',
        'a.max_attempts',
        'a.status',
        'a.answer_release_mode',
        'a.published_at',
        'a.results_released_at',
        'a.created_at',
        'a.updated_at',
        'a.created_by',
        'u.first_name',
        'u.last_name',
      )
      .orderBy('a.created_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const ids = headers.map((h) => h.id);
    const [countsMap, targetsMap] = await Promise.all([
      this.loadQuestionCountsByAssessmentIds(ids),
      this.loadTargetsByAssessmentIds(ids),
    ]);

    return {
      items: headers.map((h) => this.mapTeacherListItem(h, countsMap.get(h.id) ?? 0, targetsMap.get(h.id) ?? [])),
      total,
      page,
      pageSize,
    };
  }

  async findTeacherAssessmentById(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<TeacherAssessmentDetailDto> {
    const header = await this.loadAuthorizedTeacherHeader(actor, assessmentId);
    const [targetsMap, questionRows] = await Promise.all([
      this.loadTargetsByAssessmentIds([assessmentId]),
      knexConnection('assessment_questions_table')
        .where({ assessment_id: assessmentId })
        .orderBy('sequence_number', 'asc')
        .select<QuestionSnapshotRow[]>(
          'id',
          'assessment_id',
          'source_type',
          'question_id',
          'question_text_snapshot',
          'question_type',
          'options_snapshot',
          'correct_answer_snapshot',
          'explanation_snapshot',
          'source_updated_at',
          'sequence_number',
          'marks',
        ),
    ]);

    const questions: TeacherAssessmentQuestionDto[] = questionRows.map((row) => {
      const options = parseJsonValue<SnapshotOption[] | null>(row.options_snapshot, null);
      const answerSnapshot = parseJsonValue<CorrectAnswerSnapshot>(row.correct_answer_snapshot, {
        answerText: '',
      });
      return {
        id: row.id,
        sourceType: row.source_type,
        questionId: row.question_id,
        sequenceNumber: row.sequence_number,
        questionType: QUESTION_TYPE_CODE_TO_LABEL[row.question_type] ?? String(row.question_type),
        questionText: row.question_text_snapshot,
        options,
        correctOptionIds: answerSnapshot.correctOptionIds ?? [],
        correctAnswer: answerSnapshot.answerText ?? '',
        explanation: row.explanation_snapshot ?? null,
        sourceUpdatedAt: toIso(row.source_updated_at),
        marks: row.marks !== null ? Number(row.marks) : null,
      };
    });

    return {
      ...this.mapTeacherListItem(header, questions.length, targetsMap.get(assessmentId) ?? []),
      questions,
    };
  }

  async findEligibleStudentUserIds(assessmentId: string): Promise<string[]> {
    const header = await knexConnection('assessments_table')
      .where({ id: assessmentId, status: AssessmentStatusCode.PUBLISHED })
      .first<{
        org_id: string;
        branch_id: string;
        class_id: string;
        academic_session_id: string;
      }>('org_id', 'branch_id', 'class_id', 'academic_session_id');
    if (!header) return [];

    const targets = await knexConnection('assessment_targets_table')
      .where({ assessment_id: assessmentId, status: AssessmentTargetStatusCode.ACTIVE })
      .select<{ section_id: string | null; batch_id: string | null }[]>('section_id', 'batch_id');

    const sectionIds = targets.map((t) => t.section_id).filter((v): v is string => Boolean(v));
    const batchIds = targets.map((t) => t.batch_id).filter((v): v is string => Boolean(v));
    if (sectionIds.length === 0 && batchIds.length === 0) return [];

    const rows = await knexConnection('organisation_student_table')
      .where({
        org_id: header.org_id,
        branch_id: header.branch_id,
        class_id: header.class_id,
        academic_session_id: header.academic_session_id,
        status: 1,
      })
      .andWhere(function matchTargetGroups() {
        if (sectionIds.length > 0 && batchIds.length > 0) {
          this.whereIn('section_id', sectionIds).orWhereIn('batch_id', batchIds);
        } else if (sectionIds.length > 0) {
          this.whereIn('section_id', sectionIds);
        } else {
          this.whereIn('batch_id', batchIds);
        }
      })
      .distinct<{ user_id: string }[]>('user_id');

    return rows.map((r) => r.user_id).filter(Boolean);
  }

  async findStudentAssessmentsPage(
    actor: AssessmentActor,
    query: ListStudentAssessmentsQueryDto,
  ): Promise<StudentAssessmentPageDto> {
    if (actor.branchId && actor.branchId !== query.branchId) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }
    const sessionId = await this.resolveSessionId(actor.orgId);
    const groupCol = query.groupType === 'sections' ? 'section_id' : 'batch_id';
    const mappingTable = query.groupType === 'sections' ? 'section_subjects_table' : 'batch_subjects_table';

    const [enrollment, subjectMapping] = await Promise.all([
      knexConnection('organisation_student_table')
        .where({
          user_id: actor.uid,
          org_id: actor.orgId,
          branch_id: query.branchId,
          [groupCol]: query.groupId,
          academic_session_id: sessionId,
          status: 1,
        })
        .first<{ id: string; class_id: string }>('id', 'class_id'),
      knexConnection(mappingTable)
        .where({
          [groupCol]: query.groupId,
          subject_id: query.subjectId,
          academic_session_id: sessionId,
        })
        .first<{ id: string }>('id'),
    ]);

    if (!enrollment) {
      throw new ForbiddenException('Student is not enrolled in this class group for the current session');
    }
    if (!subjectMapping) {
      throw new NotFoundException('Subject is not mapped to your section or batch for the current session');
    }

    const pageSize = query.pageSize ?? 20;
    const base = knexConnection('assessments_table as a')
      .join('assessment_targets_table as t', 't.assessment_id', 'a.id')
      .leftJoin('users_table as u', 'u.id', 'a.created_by')
      .where({
        'a.org_id': actor.orgId,
        'a.branch_id': query.branchId,
        'a.academic_session_id': sessionId,
        'a.class_id': enrollment.class_id,
        'a.subject_id': query.subjectId,
        [`t.${groupCol}`]: query.groupId,
        't.status': AssessmentTargetStatusCode.ACTIVE,
      })
      .whereIn('a.status', [AssessmentStatusCode.PUBLISHED, AssessmentStatusCode.CLOSED])
      .andWhere(function hideClosedPractice() {
        this.where('a.status', AssessmentStatusCode.PUBLISHED).orWhere('a.delivery_mode', '!=', 'practice');
      });

    if (query.category) {
      base.where('a.delivery_mode', query.category === 'practice' ? '=' : '!=', 'practice');
    }
    const countRow = await base.clone().countDistinct<{ total: string | number }>('a.id as total').first();
    const total = Number(countRow?.total ?? 0);
    const page = total === 0 ? 1 : Math.min(query.page ?? 1, Math.ceil(total / pageSize));

    const rows = await base
      .clone()
      .select<AssessmentHeaderRow[]>(
        'a.id',
        'a.assessment_name',
        'a.description',
        'a.delivery_mode',
        'a.total_marks',
        'a.passing_marks',
        'a.duration_minutes',
        'a.start_time',
        'a.end_time',
        'a.max_attempts',
        'a.answer_release_mode',
        'a.published_at',
        'a.results_released_at',
        'u.first_name',
        'u.last_name',
      )
      .orderBy('a.published_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    const ids = rows.map((r) => r.id);
    const [countsMap, attemptMap] = await Promise.all([
      this.loadQuestionCountsByAssessmentIds(ids),
      this.loadStudentAttemptSummaries(actor.uid, ids),
    ]);

    return {
      items: rows.map((r) => {
        const summary = attemptMap.get(r.id);
        return this.mapStudentListItem(
          r,
          countsMap.get(r.id) ?? 0,
          summary?.count ?? 0,
          summary?.latest ?? null,
        );
      }),
      total,
      page,
      pageSize,
    };
  }

  async findStudentAssessmentById(
    actor: AssessmentActor,
    assessmentId: string,
  ): Promise<StudentAssessmentDetailDto> {
    const header = await knexConnection('assessments_table as a')
      .leftJoin('users_table as u', 'u.id', 'a.created_by')
      .where({
        'a.id': assessmentId,
        'a.org_id': actor.orgId,
      })
      .whereIn('a.status', [AssessmentStatusCode.PUBLISHED, AssessmentStatusCode.CLOSED])
      .andWhere(function hideClosedPractice() {
        this.where('a.status', AssessmentStatusCode.PUBLISHED).orWhere('a.delivery_mode', '!=', 'practice');
      })
      .andWhere(function branchFilter() {
        if (actor.branchId) {
          this.where('a.branch_id', actor.branchId);
        }
      })
      .whereExists(function checkEnrollmentAndTarget() {
        this.select(1)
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
          .andWhere(function matchGroupAndSubject() {
            this.where(function matchSection() {
              this.whereRaw('t.section_id = ost.section_id').whereExists(function secSubject() {
                this.select(1)
                  .from('section_subjects_table as ss')
                  .whereRaw('ss.section_id = t.section_id')
                  .whereRaw('ss.subject_id = a.subject_id')
                  .whereRaw('ss.academic_session_id = a.academic_session_id');
              });
            }).orWhere(function matchBatch() {
              this.whereRaw('t.batch_id = ost.batch_id').whereExists(function batchSubject() {
                this.select(1)
                  .from('batch_subjects_table as bs')
                  .whereRaw('bs.batch_id = t.batch_id')
                  .whereRaw('bs.subject_id = a.subject_id')
                  .whereRaw('bs.academic_session_id = a.academic_session_id');
              });
            });
          });
      })
      .first<AssessmentHeaderRow>(
        'a.id',
        'a.branch_id',
        'a.class_id',
        'a.subject_id',
        'a.assessment_name',
        'a.description',
        'a.delivery_mode',
        'a.total_marks',
        'a.passing_marks',
        'a.duration_minutes',
        'a.start_time',
        'a.end_time',
        'a.max_attempts',
        'a.answer_release_mode',
        'a.published_at',
        'a.results_released_at',
        'u.first_name',
        'u.last_name',
      );

    if (!header) {
      throw new NotFoundException('Assessment not found');
    }

    const isPractice = header.delivery_mode === 'practice';
    const answersReleased =
      isPractice && (header.answer_release_mode === 'immediate' || header.results_released_at !== null);

    if (!isPractice) {
      const [countsMap, attemptMap] = await Promise.all([
        this.loadQuestionCountsByAssessmentIds([assessmentId]),
        this.loadStudentAttemptSummaries(actor.uid, [assessmentId]),
      ]);
      const summary = attemptMap.get(assessmentId);
      return {
        ...this.mapStudentListItem(
          header,
          countsMap.get(assessmentId) ?? 0,
          summary?.count ?? 0,
          summary?.latest ?? null,
        ),
        subjectId: header.subject_id,
        classId: header.class_id,
        branchId: header.branch_id,
        questions: [],
      };
    }

    const questionRows = await knexConnection('assessment_questions_table')
      .where({ assessment_id: assessmentId })
      .orderBy('sequence_number', 'asc')
      .select<QuestionSnapshotRow[]>(
        'id',
        'question_text_snapshot',
        'question_type',
        'options_snapshot',
        'sequence_number',
        'marks',
        ...(answersReleased ? (['correct_answer_snapshot', 'explanation_snapshot'] as const) : []),
      );

    const questions: StudentPracticeQuestionDto[] = questionRows.map((row) => {
      const base: StudentPracticeQuestionDto = {
        id: row.id,
        sequenceNumber: row.sequence_number,
        questionType: QUESTION_TYPE_CODE_TO_LABEL[row.question_type] ?? String(row.question_type),
        questionText: row.question_text_snapshot,
        options: parseJsonValue<SnapshotOption[] | null>(row.options_snapshot, null),
        marks: row.marks !== null ? Number(row.marks) : null,
      };
      if (answersReleased) {
        const answerSnapshot = parseJsonValue<CorrectAnswerSnapshot>(row.correct_answer_snapshot, {
          answerText: '',
        });
        base.correctOptionIds = answerSnapshot.correctOptionIds ?? [];
        base.correctAnswer = answerSnapshot.answerText ?? '';
        base.explanation = row.explanation_snapshot ?? null;
      }
      return base;
    });

    return {
      ...this.mapStudentListItem(header, questions.length),
      subjectId: header.subject_id,
      classId: header.class_id,
      branchId: header.branch_id,
      questions,
    };
  }

  private async loadAuthorizedTeacherHeader(
    actor: AssessmentActor,
    assessmentId: string,
    db: Knex | Knex.Transaction = knexConnection,
    requireManage = false,
    forUpdate = false,
  ): Promise<AssessmentHeaderRow> {
    const query = db('assessments_table as a')
      .leftJoin('users_table as u', 'u.id', 'a.created_by')
      .where({ 'a.id': assessmentId, 'a.org_id': actor.orgId });

    if (actor.branchId) {
      query.andWhere('a.branch_id', actor.branchId);
    }
    if (forUpdate) {
      query.forUpdate('a');
    }

    const header = await query.first<AssessmentHeaderRow>(
      'a.id',
      'a.internal_id',
      'a.org_id',
      'a.branch_id',
      'a.academic_session_id',
      'a.class_id',
      'a.subject_id',
      'a.assessment_name',
      'a.assessment_type',
      'a.delivery_mode',
      'a.description',
      'a.total_marks',
      'a.passing_marks',
      'a.duration_minutes',
      'a.start_time',
      'a.end_time',
      'a.max_attempts',
      'a.status',
      'a.answer_release_mode',
      'a.published_at',
      'a.results_released_at',
      'a.created_at',
      'a.updated_at',
      'a.created_by',
      'u.first_name',
      'u.last_name',
    );

    if (!header) {
      throw new NotFoundException('Assessment not found');
    }

    if (actor.role === 'teacher') {
      const isCreator = header.created_by === actor.uid;
      if (requireManage && !isCreator) {
        throw new ForbiddenException('Only the creator or an administrator can modify this assessment');
      }
      if (!isCreator) {
        const assigned = await db('assessment_targets_table as t')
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
    }

    return header;
  }

  private async insertQuestionSnapshots(
    trx: Knex.Transaction,
    assessmentId: string,
    snapshots: NormalizedQuestionSnapshot[],
  ): Promise<void> {
    if (snapshots.length === 0) return;
    await trx('assessment_questions_table').insert(
      snapshots.map((s) => ({
        id: randomUUID(),
        assessment_id: assessmentId,
        source_type: s.sourceType,
        question_id: s.questionId,
        question_text_snapshot: s.questionTextSnapshot,
        question_type: s.questionType,
        options_snapshot: s.optionsSnapshot ? JSON.stringify(s.optionsSnapshot) : null,
        correct_answer_snapshot: JSON.stringify(s.correctAnswerSnapshot),
        explanation_snapshot: s.explanationSnapshot,
        source_updated_at: s.sourceUpdatedAt,
        marks: s.marks,
        negative_marks: null,
        sequence_number: s.sequenceNumber,
      })),
    );
  }

  private async insertTargets(
    trx: Knex.Transaction,
    assessmentId: string,
    assignedBy: string,
    targets: NormalizedTarget[],
  ): Promise<void> {
    if (targets.length === 0) return;
    await trx('assessment_targets_table').insert(
      targets.map((t) => ({
        id: randomUUID(),
        assessment_id: assessmentId,
        section_id: t.groupType === 'sections' ? t.groupId : null,
        batch_id: t.groupType === 'batches' ? t.groupId : null,
        assigned_by: assignedBy,
        status: AssessmentTargetStatusCode.ACTIVE,
      })),
    );
  }

  private async loadQuestionCountsByAssessmentIds(ids: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (ids.length === 0) return map;
    const rows = (await knexConnection('assessment_questions_table')
      .whereIn('assessment_id', ids)
      .groupBy('assessment_id')
      .select('assessment_id')
      .count('id as count')) as unknown as { assessment_id: string; count: string | number }[];
    for (const r of rows) {
      map.set(r.assessment_id, Number(r.count));
    }
    return map;
  }

  private async loadTargetsByAssessmentIds(
    ids: string[],
  ): Promise<Map<string, AssessmentTargetViewDto[]>> {
    const map = new Map<string, AssessmentTargetViewDto[]>();
    if (ids.length === 0) return map;
    const rows = await knexConnection('assessment_targets_table as t')
      .leftJoin('sections_table as s', 's.id', 't.section_id')
      .leftJoin('batches_table as b', 'b.id', 't.batch_id')
      .whereIn('t.assessment_id', ids)
      .andWhere('t.status', AssessmentTargetStatusCode.ACTIVE)
      .select<TargetRow[]>(
        't.id',
        't.assessment_id',
        't.section_id',
        't.batch_id',
        's.section_code',
        'b.batch_name',
        'b.batch_code',
        't.status',
        't.assigned_at',
      );
    for (const r of rows) {
      const list = map.get(r.assessment_id) ?? [];
      const isSection = Boolean(r.section_id);
      list.push({
        id: r.id,
        groupType: isSection ? 'sections' : 'batches',
        groupId: (isSection ? r.section_id : r.batch_id)!,
        groupName: isSection
          ? (r.section_code ?? 'Section')
          : (r.batch_name?.trim() || r.batch_code || 'Batch'),
        status: CODE_TO_TARGET_STATUS[r.status] ?? 'active',
        assignedAt: toIso(r.assigned_at) ?? '',
      });
      map.set(r.assessment_id, list);
    }
    return map;
  }

  private mapTeacherListItem(
    h: AssessmentHeaderRow,
    questionCount: number,
    targets: AssessmentTargetViewDto[],
  ): TeacherAssessmentListItemDto {
    return {
      id: h.id,
      internalId: h.internal_id,
      assessmentName: h.assessment_name,
      description: h.description ?? null,
      deliveryMode: h.delivery_mode,
      status: CODE_TO_ASSESSMENT_STATUS[h.status] ?? 'draft',
      answerReleaseMode: h.answer_release_mode,
      answersReleased: h.answer_release_mode === 'immediate' || h.results_released_at !== null,
      branchId: h.branch_id,
      classId: h.class_id,
      subjectId: h.subject_id,
      academicSessionId: h.academic_session_id,
      questionCount,
      totalMarks: h.total_marks !== null && h.total_marks !== undefined ? Number(h.total_marks) : null,
      passingMarks: h.passing_marks !== null && h.passing_marks !== undefined ? Number(h.passing_marks) : null,
      durationMinutes: h.duration_minutes ?? null,
      startTime: toIso(h.start_time),
      endTime: toIso(h.end_time),
      maxAttempts: h.max_attempts ?? 1,
      targets,
      createdBy: h.created_by,
      createdByName: formatPersonName(h.first_name, h.last_name),
      publishedAt: toIso(h.published_at),
      resultsReleasedAt: toIso(h.results_released_at),
      createdAt: toIso(h.created_at) ?? '',
      updatedAt: toIso(h.updated_at) ?? '',
    };
  }

  private async loadStudentAttemptSummaries(
    studentUserId: string,
    assessmentIds: string[],
  ): Promise<
    Map<
      string,
      {
        count: number;
        latest: {
          id: string;
          attemptNumber: number;
          status: 'in_progress' | 'submitted' | 'auto_submitted' | 'graded';
          startedAt: string;
          expiresAt: string | null;
          submittedAt: string | null;
          obtainedMarks: number | null;
          totalMarksSnapshot: number;
          resultsReleased: boolean;
        };
      }
    >
  > {
    const map = new Map();
    if (assessmentIds.length === 0) return map;
    const rankedSubquery = knexConnection('assessment_attempts_table as att')
      .join('assessments_table as a', 'a.id', 'att.assessment_id')
      .where('att.student_user_id', studentUserId)
      .whereIn('att.assessment_id', assessmentIds)
      .select(
        'att.id',
        'att.assessment_id',
        'att.attempt_number',
        'att.status',
        'att.started_at',
        'att.expires_at',
        'att.submitted_at',
        'att.obtained_marks',
        'att.total_marks_snapshot',
        'a.results_released_at',
        knexConnection.raw('COUNT(*) OVER (PARTITION BY att.assessment_id)::int as attempt_count'),
        knexConnection.raw(
          'ROW_NUMBER() OVER (PARTITION BY att.assessment_id ORDER BY att.attempt_number DESC) as rn',
        ),
      );

    const rows = await knexConnection
      .from(rankedSubquery.as('ranked'))
      .where('rn', 1)
      .select<{
        id: string;
        assessment_id: string;
        attempt_number: number;
        status: number;
        started_at: Date | string;
        expires_at: Date | string | null;
        submitted_at: Date | string | null;
        obtained_marks: string | number | null;
        total_marks_snapshot: string | number;
        results_released_at: Date | string | null;
        attempt_count: number;
      }[]>('*');

    for (const r of rows) {
      const resultsReleased = r.results_released_at !== null;
      map.set(r.assessment_id, {
        count: Number(r.attempt_count),
        latest: {
          id: r.id,
          attemptNumber: r.attempt_number,
          status: CODE_TO_ATTEMPT_STATUS[r.status] ?? 'in_progress',
          startedAt: toIso(r.started_at) ?? '',
          expiresAt: toIso(r.expires_at),
          submittedAt: toIso(r.submitted_at),
          obtainedMarks: resultsReleased && r.obtained_marks !== null ? Number(r.obtained_marks) : null,
          totalMarksSnapshot: Number(r.total_marks_snapshot),
          resultsReleased,
        },
      });
    }
    return map;
  }

  private mapStudentListItem(
    h: AssessmentHeaderRow,
    questionCount: number,
    attemptCount = 0,
    latestAttempt: {
      id: string;
      attemptNumber: number;
      status: 'in_progress' | 'submitted' | 'auto_submitted' | 'graded';
      startedAt: string;
      expiresAt: string | null;
      submittedAt: string | null;
      obtainedMarks: number | null;
      totalMarksSnapshot: number;
      resultsReleased: boolean;
    } | null = null,
  ): StudentAssessmentListItemDto {
    return {
      id: h.id,
      assessmentName: h.assessment_name,
      description: h.description ?? null,
      deliveryMode: h.delivery_mode,
      questionCount,
      totalMarks: h.total_marks !== null && h.total_marks !== undefined ? Number(h.total_marks) : null,
      passingMarks: h.passing_marks !== null && h.passing_marks !== undefined ? Number(h.passing_marks) : null,
      durationMinutes: h.duration_minutes ?? null,
      startTime: toIso(h.start_time),
      endTime: toIso(h.end_time),
      maxAttempts: h.max_attempts ?? 1,
      teacherName: formatPersonName(h.first_name, h.last_name),
      publishedAt: toIso(h.published_at),
      answersReleased: h.answer_release_mode === 'immediate' || h.results_released_at !== null,
      attemptCount,
      latestAttempt,
    };
  }
}
