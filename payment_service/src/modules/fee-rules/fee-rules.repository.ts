import { Injectable } from '@nestjs/common';
import { Database } from '../common/database';

export interface FeeRuleRow {
  id: string;
  organisation_id: string;
  branch_id: string;
  academic_session_id: string;
  class_id: string;
  name: string;
  amount: string;
  due_day: number;
  is_active: boolean;
  created_at: Date;
}

export interface CreateFeeRuleInput {
  id: string;
  organisationId: string;
  branchId: string;
  academicSessionId: string;
  classId: string;
  name: string;
  amount: number;
  dueDay: number;
}

export interface ListFeeRulesFilter {
  organisationId: string;
  branchId?: string;
  academicSessionId?: string;
  classId?: string;
  isActive: boolean;
  page: number;
  limit: number;
}

const FEE_RULE_COLUMNS = [
  'id',
  'organisation_id',
  'branch_id',
  'academic_session_id',
  'class_id',
  'name',
  'amount',
  'due_day',
  'is_active',
  'created_at',
] as const;

@Injectable()
export class FeeRulesRepository {
  constructor(private readonly db: Database) {}

  async findActiveDuplicate(
    organisationId: string,
    branchId: string,
    academicSessionId: string,
    classId: string,
    name: string,
    excludeId?: string,
  ): Promise<FeeRuleRow | undefined> {
    const query = this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .select([...FEE_RULE_COLUMNS])
      .where({
        organisation_id: organisationId,
        branch_id: branchId,
        academic_session_id: academicSessionId,
        class_id: classId,
        is_active: true,
      })
      .whereRaw('LOWER(name) = LOWER(?)', [name.trim()]);

    if (excludeId) {
      query.whereNot('id', excludeId);
    }

    return query.first();
  }

  async create(input: CreateFeeRuleInput): Promise<FeeRuleRow> {
    const [row] = await this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .insert({
        id: input.id,
        organisation_id: input.organisationId,
        branch_id: input.branchId,
        academic_session_id: input.academicSessionId,
        class_id: input.classId,
        name: input.name.trim(),
        amount: String(input.amount),
        due_day: input.dueDay,
        is_active: true,
      })
      .returning([...FEE_RULE_COLUMNS]);

    return row;
  }

  async findById(
    id: string,
    organisationId: string,
  ): Promise<FeeRuleRow | undefined> {
    return this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .select([...FEE_RULE_COLUMNS])
      .where({ id, organisation_id: organisationId })
      .first();
  }

  async list(
    filter: ListFeeRulesFilter,
  ): Promise<{ items: FeeRuleRow[]; total: number }> {
    const base = this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .where('organisation_id', filter.organisationId)
      .andWhere('is_active', filter.isActive);

    if (filter.branchId) base.andWhere('branch_id', filter.branchId);
    if (filter.academicSessionId) {
      base.andWhere('academic_session_id', filter.academicSessionId);
    }
    if (filter.classId) base.andWhere('class_id', filter.classId);

    const countRow = await base
      .clone()
      .count<{ count: string }[]>('* as count')
      .first();

    const items = await base
      .clone()
      .select([...FEE_RULE_COLUMNS])
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(filter.limit)
      .offset((filter.page - 1) * filter.limit);

    return { items, total: Number(countRow?.count ?? 0) };
  }

  async update(
    id: string,
    organisationId: string,
    patch: {
      name?: string;
      amount?: number;
      dueDay?: number;
      isActive?: boolean;
    },
  ): Promise<FeeRuleRow | undefined> {
    const values: Record<string, unknown> = {};
    if (patch.name !== undefined) values.name = patch.name.trim();
    if (patch.amount !== undefined) values.amount = String(patch.amount);
    if (patch.dueDay !== undefined) values.due_day = patch.dueDay;
    if (patch.isActive !== undefined) values.is_active = patch.isActive;

    const [row] = await this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .where({ id, organisation_id: organisationId })
      .update(values)
      .returning([...FEE_RULE_COLUMNS]);

    return row;
  }

  async deactivate(id: string, organisationId: string): Promise<boolean> {
    const updated = await this.db
      .knex<FeeRuleRow>('payment.fee_rules')
      .where({ id, organisation_id: organisationId })
      .update({ is_active: false });

    return updated > 0;
  }
}
