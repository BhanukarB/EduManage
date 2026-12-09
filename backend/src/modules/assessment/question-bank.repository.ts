import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import knexConnection from '../../db/connector/knex';
import {
  AI_QUESTION_TYPE_MAP,
  AssessmentQuestionTypeCode,
  QUESTION_TYPE_CODE_TO_LABEL,
  type AssessmentActor,
} from './assessment.constants';
import type {
  BankQuestionDto,
  BankQuestionPageDto,
  CreateBankQuestionDto,
  ListBankQuestionsQueryDto,
  UpdateBankQuestionDto,
} from './dtos/assessment.dto';

interface BankQuestionRow {
  id: string;
  org_id: string;
  branch_id: string | null;
  class_id: string | null;
  subject_id: string;
  question_text: string;
  question_type: number;
  difficulty_level: number;
  default_marks: string | number;
  explanation: string | null;
  options: string[] | string | null;
  correct_answer: { correctOptions?: string[]; answerText?: string } | string | null;
  created_by: string;
  status: number;
  created_at: Date | string;
  updated_at: Date | string;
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

function toIso(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

@Injectable()
export class QuestionBankRepository {
  async create(actor: AssessmentActor, dto: CreateBankQuestionDto): Promise<BankQuestionDto> {
    if (actor.branchId && dto.branchId && actor.branchId !== dto.branchId) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }

    const typeCode = AI_QUESTION_TYPE_MAP[dto.questionType];
    if (!typeCode) {
      throw new BadRequestException(`Unsupported question type: ${dto.questionType}`);
    }

    const subject = await knexConnection('subjects_table')
      .where({ id: dto.subjectId, organisation_id: actor.orgId, status: 1 })
      .first<{ id: string }>('id');
    if (!subject) {
      throw new NotFoundException('Subject not found in this organisation');
    }

    const { options, correctOptions, answerText } = this.validateQuestionContent(
      typeCode,
      dto.options ?? null,
      dto.correctOptions ?? [],
      dto.correctAnswer,
    );

    const id = randomUUID();
    const [row] = await knexConnection('question_bank_table')
      .insert({
        id,
        org_id: actor.orgId,
        branch_id: dto.branchId ?? actor.branchId ?? null,
        class_id: dto.classId ?? null,
        subject_id: dto.subjectId,
        topic_id: null,
        question_text: dto.questionText.trim(),
        question_type: typeCode,
        difficulty_level: dto.difficultyLevel ?? 2,
        default_marks: dto.defaultMarks ?? 1,
        explanation: dto.explanation?.trim() || null,
        options: options ? JSON.stringify(options) : null,
        correct_answer: JSON.stringify({
          ...(correctOptions.length > 0 ? { correctOptions } : {}),
          answerText,
        }),
        created_by: actor.uid,
        status: 1,
      })
      .returning<BankQuestionRow[]>('*');
    return this.mapRow(row);
  }

  async list(actor: AssessmentActor, query: ListBankQuestionsQueryDto): Promise<BankQuestionPageDto> {
    const pageSize = query.pageSize ?? 20;
    const base = knexConnection('question_bank_table')
      .where({ org_id: actor.orgId, status: 1 });

    if (actor.branchId) {
      base.andWhere(function branchScope() {
        this.where('branch_id', actor.branchId).orWhereNull('branch_id');
      });
    } else if (query.branchId) {
      base.andWhere(function branchScope() {
        this.where('branch_id', query.branchId).orWhereNull('branch_id');
      });
    }

    if (query.classId) {
      base.andWhere(function classScope() {
        this.where('class_id', query.classId).orWhereNull('class_id');
      });
    }
    if (query.subjectId) base.andWhere('subject_id', query.subjectId);
    if (query.search?.trim()) {
      base.andWhereRaw('question_text ILIKE ?', [`%${query.search.trim()}%`]);
    }

    const countRow = await base.clone().count<{ total: string | number }>('id as total').first();
    const total = Number(countRow?.total ?? 0);
    const page = total === 0 ? 1 : Math.min(query.page ?? 1, Math.ceil(total / pageSize));

    const rows = await base
      .clone()
      .select<BankQuestionRow[]>('*')
      .orderBy('created_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    return {
      items: rows.map((r) => this.mapRow(r)),
      total,
      page,
      pageSize,
    };
  }

  async update(
    actor: AssessmentActor,
    id: string,
    dto: UpdateBankQuestionDto,
  ): Promise<BankQuestionDto> {
    const existing = await knexConnection('question_bank_table')
      .where({ id, org_id: actor.orgId, status: 1 })
      .first<BankQuestionRow>();
    if (!existing) {
      throw new NotFoundException('Question not found');
    }
    if (actor.branchId && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }
    if (actor.role === 'teacher' && existing.created_by !== actor.uid) {
      throw new ForbiddenException('Only the creator or an administrator can edit this question');
    }

    const existingAns = parseJson<{ correctOptions?: string[]; answerText?: string }>(
      existing.correct_answer,
      {},
    );
    const nextOptions =
      dto.options !== undefined
        ? dto.options
        : parseJson<string[] | null>(existing.options, null);
    const nextCorrectOptions =
      dto.correctOptions !== undefined ? dto.correctOptions : (existingAns.correctOptions ?? []);
    const nextAnswerText =
      dto.correctAnswer !== undefined ? dto.correctAnswer : (existingAns.answerText ?? '');

    const validated = this.validateQuestionContent(
      existing.question_type,
      nextOptions,
      nextCorrectOptions,
      nextAnswerText,
    );

    const updates: Record<string, unknown> = { updated_at: knexConnection.fn.now() };
    if (dto.questionText !== undefined) updates.question_text = dto.questionText.trim();
    if (dto.difficultyLevel !== undefined) updates.difficulty_level = dto.difficultyLevel;
    if (dto.defaultMarks !== undefined) updates.default_marks = dto.defaultMarks;
    if (dto.explanation !== undefined) updates.explanation = dto.explanation.trim() || null;
    if (
      dto.options !== undefined ||
      dto.correctOptions !== undefined ||
      dto.correctAnswer !== undefined
    ) {
      updates.options = validated.options ? JSON.stringify(validated.options) : null;
      updates.correct_answer = JSON.stringify({
        ...(validated.correctOptions.length > 0 ? { correctOptions: validated.correctOptions } : {}),
        answerText: validated.answerText,
      });
    }

    const [updated] = await knexConnection('question_bank_table')
      .where({ id, org_id: actor.orgId, status: 1 })
      .update(updates)
      .returning<BankQuestionRow[]>('*');
    return this.mapRow(updated);
  }

  async softDelete(actor: AssessmentActor, id: string): Promise<void> {
    const existing = await knexConnection('question_bank_table')
      .where({ id, org_id: actor.orgId, status: 1 })
      .first<Pick<BankQuestionRow, 'branch_id' | 'created_by'>>('branch_id', 'created_by');
    if (!existing) {
      throw new NotFoundException('Question not found');
    }
    if (actor.branchId && existing.branch_id !== actor.branchId) {
      throw new ForbiddenException('Branch is outside your active assignment');
    }
    if (actor.role === 'teacher' && existing.created_by !== actor.uid) {
      throw new ForbiddenException('Only the creator or an administrator can delete this question');
    }

    await knexConnection('question_bank_table')
      .where({ id })
      .update({ status: 2, updated_at: knexConnection.fn.now() });
  }

  async findActiveByIds(
    orgId: string,
    ids: string[],
    branchId?: string | null,
  ): Promise<BankQuestionDto[]> {
    if (ids.length === 0) return [];
    const query = knexConnection('question_bank_table')
      .where({ org_id: orgId, status: 1 })
      .whereIn('id', ids);
    if (branchId) {
      query.andWhere(function branchScope() {
        this.where('branch_id', branchId).orWhereNull('branch_id');
      });
    }
    const rows = await query.select<BankQuestionRow[]>('*');
    return rows.map((r) => this.mapRow(r));
  }

  private validateQuestionContent(
    typeCode: number,
    rawOptions: string[] | null,
    rawCorrectOptions: string[],
    rawAnswer: string,
  ): { options: string[] | null; correctOptions: string[]; answerText: string } {
    const answerText = rawAnswer.trim();
    if (!answerText) {
      throw new BadRequestException('Correct answer is required');
    }

    if (
      typeCode === AssessmentQuestionTypeCode.MCQ ||
      typeCode === AssessmentQuestionTypeCode.MULTIPLE_SELECT
    ) {
      const options = (rawOptions ?? []).map((o) => o.trim()).filter(Boolean);
      const correctOptions = rawCorrectOptions.map((c) => c.trim()).filter(Boolean);
      if (options.length < 2 || new Set(options).size !== options.length) {
        throw new BadRequestException('Choice questions require at least 2 unique options');
      }
      if (
        correctOptions.length === 0 ||
        (typeCode === AssessmentQuestionTypeCode.MCQ && correctOptions.length !== 1) ||
        correctOptions.some((c) => !options.includes(c))
      ) {
        throw new BadRequestException('Correct options must be valid entries from the options list');
      }
      return { options, correctOptions, answerText };
    }

    if (typeCode === AssessmentQuestionTypeCode.TRUE_FALSE && !/^(true|false)$/i.test(answerText)) {
      throw new BadRequestException('True/false answer must be "true" or "false"');
    }

    if (typeCode === AssessmentQuestionTypeCode.NUMERICAL && Number.isNaN(Number(answerText))) {
      throw new BadRequestException('Numerical answer must be a valid number');
    }

    return { options: null, correctOptions: [], answerText };
  }

  private mapRow(row: BankQuestionRow): BankQuestionDto {
    const options = parseJson<string[] | null>(row.options, null);
    const ans = parseJson<{ correctOptions?: string[]; answerText?: string }>(
      row.correct_answer,
      {},
    );
    return {
      id: row.id,
      orgId: row.org_id,
      branchId: row.branch_id,
      classId: row.class_id,
      subjectId: row.subject_id,
      questionText: row.question_text,
      questionType: QUESTION_TYPE_CODE_TO_LABEL[row.question_type] ?? String(row.question_type),
      difficultyLevel: row.difficulty_level,
      defaultMarks: Number(row.default_marks),
      options,
      correctOptions: ans.correctOptions ?? [],
      correctAnswer: ans.answerText ?? '',
      explanation: row.explanation,
      createdBy: row.created_by,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  }
}
