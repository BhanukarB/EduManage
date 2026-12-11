import { Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { Database } from '../common/database';
import type { InvoiceFilterStatus } from './dtos/invoice.dto';

export interface InvoiceRow {
  id: string;
  organisation_id: string;
  branch_id: string;
  academic_session_id: string;
  student_id: string;
  fee_rule_id: string | null;
  description: string;
  billing_month: Date | string | null;
  amount: string;
  due_date: Date | string;
  voided_at: Date | null;
  created_at: Date;
}

export interface InvoiceWithTotalsRow extends InvoiceRow {
  captured_amount: string;
  refunded_amount: string;
  full_count?: string;
}

export interface InvoiceListSummaryRow {
  invoice_count: string;
  paid_count: string;
  unpaid_count: string;
  overdue_count: string;
  billed_amount: string;
  net_paid: string;
  outstanding_amount: string;
}

export interface InvoicePaymentRow {
  id: string;
  amount: string;
  method: number;
  status: number;
  paid_at: Date | null;
  recorded_by: string | null;
  gateway_payment_id: string | null;
  refunded_amount: string;
}

export interface ListInvoicesFilter {
  organisationId: string;
  branchId?: string;
  academicSessionId?: string;
  classId?: string;
  batchId?: string;
  feeRuleId?: string;
  studentId?: string;
  allowedStudentIds?: string[];
  billingMonth?: string;
  status?: InvoiceFilterStatus;
  todayDate: string;
  page: number;
  limit: number;
}

const INVOICE_COLUMNS = [
  'i.id',
  'i.organisation_id',
  'i.branch_id',
  'i.academic_session_id',
  'i.student_id',
  'i.fee_rule_id',
  'i.description',
  'i.billing_month',
  'i.amount',
  'i.due_date',
  'i.voided_at',
  'i.created_at',
] as const;

@Injectable()
export class InvoicesRepository {
  constructor(private readonly db: Database) {}

  async create(input: {
    id: string;
    organisationId: string;
    branchId: string;
    academicSessionId: string;
    studentId: string;
    description: string;
    amount: number;
    dueDate: string;
  }): Promise<InvoiceRow> {
    const [row] = await this.db
      .knex<InvoiceRow>('payment.invoices')
      .insert({
        id: input.id,
        organisation_id: input.organisationId,
        branch_id: input.branchId,
        academic_session_id: input.academicSessionId,
        student_id: input.studentId,
        fee_rule_id: null,
        description: input.description.trim(),
        billing_month: null,
        amount: String(input.amount),
        due_date: input.dueDate,
      })
      .returning([
        'id',
        'organisation_id',
        'branch_id',
        'academic_session_id',
        'student_id',
        'fee_rule_id',
        'description',
        'billing_month',
        'amount',
        'due_date',
        'voided_at',
        'created_at',
      ]);

    return row;
  }

  async findLatestBillingMonth(filter: {
    organisationId: string;
    branchId?: string;
    academicSessionId?: string;
    feeRuleId: string;
  }): Promise<Date | string | null> {
    const query = this.db
      .knex('payment.invoices')
      .max<{ max: Date | string | null }>('billing_month as max')
      .where({
        organisation_id: filter.organisationId,
        fee_rule_id: filter.feeRuleId,
      })
      .whereNotNull('billing_month');

    if (filter.branchId) query.andWhere('branch_id', filter.branchId);
    if (filter.academicSessionId) {
      query.andWhere('academic_session_id', filter.academicSessionId);
    }

    const row = await query.first();
    return row?.max ?? null;
  }

  private buildScopedInvoicesBase(
    qb: Knex.Transaction | Knex,
    filter: ListInvoicesFilter,
  ): Knex.QueryBuilder {
    const query = qb('payment.invoices as i')
      .select(...INVOICE_COLUMNS)
      .where('i.organisation_id', filter.organisationId);

    if (filter.branchId) query.andWhere('i.branch_id', filter.branchId);
    if (filter.academicSessionId) {
      query.andWhere('i.academic_session_id', filter.academicSessionId);
    }
    if (filter.feeRuleId) query.andWhere('i.fee_rule_id', filter.feeRuleId);
    if (filter.studentId) query.andWhere('i.student_id', filter.studentId);
    if (filter.allowedStudentIds) {
      query.whereIn('i.student_id', filter.allowedStudentIds);
    }
    if (filter.billingMonth) {
      query.andWhere('i.billing_month', filter.billingMonth);
    }
    if (filter.classId || filter.batchId) {
      query.whereExists((sub: Knex.QueryBuilder) => {
        sub
          .select(1)
          .from('public.organisation_student_table as os')
          .whereRaw('os.user_id = i.student_id')
          .andWhereRaw('os.org_id = i.organisation_id')
          .andWhereRaw('os.branch_id = i.branch_id')
          .andWhereRaw('os.academic_session_id = i.academic_session_id');
        if (filter.classId) sub.andWhere('os.class_id', filter.classId);
        if (filter.batchId) sub.andWhere('os.batch_id', filter.batchId);
      });
    }

    return query;
  }

  async listPagedWithSummary(filter: ListInvoicesFilter): Promise<{
    items: InvoiceWithTotalsRow[];
    total: number;
    summary: InvoiceListSummaryRow;
  }> {
    if (filter.allowedStudentIds && filter.allowedStudentIds.length === 0) {
      return {
        items: [],
        total: 0,
        summary: {
          invoice_count: '0',
          paid_count: '0',
          unpaid_count: '0',
          overdue_count: '0',
          billed_amount: '0',
          net_paid: '0',
          outstanding_amount: '0',
        },
      };
    }

    return this.db.knex.transaction(
      async (trx) => {
        const scopedBase = this.buildScopedInvoicesBase(trx, filter);

        const withAggregates = (includeVoided: boolean): Knex.QueryBuilder =>
          trx
            .with('scoped', (qb: Knex.QueryBuilder) => {
              void qb.from(scopedBase.clone().as('s')).modify((q) => {
                if (!includeVoided) q.whereNull('s.voided_at');
              });
            })
            .with('cap', (qb: Knex.QueryBuilder) => {
              void qb
                .from('payment.payments as p')
                .select('p.invoice_id')
                .sum('p.amount as captured_amount')
                .where('p.organisation_id', filter.organisationId)
                .andWhere('p.status', 3)
                .whereIn('p.invoice_id', trx('scoped').select('id'))
                .groupBy('p.invoice_id');
            })
            .with('ref', (qb: Knex.QueryBuilder) => {
              void qb
                .from('payment.refunds as r')
                .join('payment.payments as p', 'p.id', 'r.payment_id')
                .select('p.invoice_id')
                .sum('r.amount as refunded_amount')
                .where('p.organisation_id', filter.organisationId)
                .andWhere('p.status', 3)
                .andWhere('r.status', 2)
                .whereIn('p.invoice_id', trx('scoped').select('id'))
                .groupBy('p.invoice_id');
            })
            .from('scoped as i')
            .leftJoin('cap', 'cap.invoice_id', 'i.id')
            .leftJoin('ref', 'ref.invoice_id', 'i.id');

        const netPaidExpr =
          '(COALESCE(cap.captured_amount, 0) - COALESCE(ref.refunded_amount, 0))';
        const outstandingExpr = `GREATEST(0, i.amount - ${netPaidExpr})`;

        const summaryRow = await withAggregates(false)
          .select(
            trx.raw('COUNT(*)::text AS invoice_count'),
            trx.raw(
              `COUNT(*) FILTER (WHERE ${outstandingExpr} = 0)::text AS paid_count`,
            ),
            trx.raw(
              `COUNT(*) FILTER (WHERE ${outstandingExpr} > 0)::text AS unpaid_count`,
            ),
            trx.raw(
              `COUNT(*) FILTER (WHERE ${outstandingExpr} > 0 AND i.due_date < ?)::text AS overdue_count`,
              [filter.todayDate],
            ),
            trx.raw('COALESCE(SUM(i.amount), 0)::text AS billed_amount'),
            trx.raw(`COALESCE(SUM(${netPaidExpr}), 0)::text AS net_paid`),
            trx.raw(
              `COALESCE(SUM(${outstandingExpr}), 0)::text AS outstanding_amount`,
            ),
          )
          .first<InvoiceListSummaryRow>();

        const listQuery = withAggregates(filter.status === 'VOID');
        if (filter.status === 'VOID') {
          listQuery.whereNotNull('i.voided_at');
        } else if (filter.status === 'PAID') {
          listQuery.whereRaw(`${outstandingExpr} = 0`);
        } else if (filter.status === 'UNPAID') {
          listQuery.whereRaw(`${outstandingExpr} > 0`);
        } else if (filter.status === 'OVERDUE') {
          listQuery.whereRaw(`${outstandingExpr} > 0 AND i.due_date < ?`, [
            filter.todayDate,
          ]);
        }

        const items = await listQuery
          .clone()
          .select<InvoiceWithTotalsRow[]>(
            ...INVOICE_COLUMNS,
            trx.raw(
              'COALESCE(cap.captured_amount, 0)::text as captured_amount',
            ),
            trx.raw(
              'COALESCE(ref.refunded_amount, 0)::text as refunded_amount',
            ),
            trx.raw('COUNT(*) OVER()::text as full_count'),
          )
          .orderBy('i.due_date', 'desc')
          .orderBy('i.id', 'desc')
          .limit(filter.limit)
          .offset((filter.page - 1) * filter.limit);

        let total = items.length > 0 ? Number(items[0].full_count ?? 0) : 0;
        if (items.length === 0 && filter.page > 1) {
          const countRow = await listQuery
            .clone()
            .count<{ count: string }[]>('* as count')
            .first();
          total = Number(countRow?.count ?? 0);
        }

        return {
          items,
          total,
          summary: summaryRow ?? {
            invoice_count: '0',
            paid_count: '0',
            unpaid_count: '0',
            overdue_count: '0',
            billed_amount: '0',
            net_paid: '0',
            outstanding_amount: '0',
          },
        };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  async findByIdWithTotals(
    id: string,
    organisationId: string,
  ): Promise<InvoiceWithTotalsRow | undefined> {
    const capturedSubquery = this.db
      .knex('payment.payments as p')
      .select('p.invoice_id')
      .sum<{ captured_amount: string }>('p.amount as captured_amount')
      .where('p.organisation_id', organisationId)
      .andWhere('p.invoice_id', id)
      .andWhere('p.status', 3)
      .groupBy('p.invoice_id')
      .as('cap');

    const refundedSubquery = this.db
      .knex('payment.refunds as r')
      .join('payment.payments as p', 'p.id', 'r.payment_id')
      .select('p.invoice_id')
      .sum<{ refunded_amount: string }>('r.amount as refunded_amount')
      .where('p.organisation_id', organisationId)
      .andWhere('p.invoice_id', id)
      .andWhere('p.status', 3)
      .andWhere('r.status', 2)
      .groupBy('p.invoice_id')
      .as('ref');

    return this.db
      .knex('payment.invoices as i')
      .leftJoin(capturedSubquery, 'cap.invoice_id', 'i.id')
      .leftJoin(refundedSubquery, 'ref.invoice_id', 'i.id')
      .select<InvoiceWithTotalsRow[]>(
        ...INVOICE_COLUMNS,
        this.db.knex.raw(
          'COALESCE(cap.captured_amount, 0)::text as captured_amount',
        ),
        this.db.knex.raw(
          'COALESCE(ref.refunded_amount, 0)::text as refunded_amount',
        ),
      )
      .where('i.id', id)
      .andWhere('i.organisation_id', organisationId)
      .first();
  }

  async findInvoicePayments(
    invoiceId: string,
    organisationId: string,
  ): Promise<InvoicePaymentRow[]> {
    const refundedSubquery = this.db
      .knex('payment.refunds as r')
      .select('r.payment_id')
      .sum<{ refunded_amount: string }>('r.amount as refunded_amount')
      .where('r.status', 2)
      .groupBy('r.payment_id')
      .as('ref');

    return this.db
      .knex('payment.payments as p')
      .leftJoin(refundedSubquery, 'ref.payment_id', 'p.id')
      .select<InvoicePaymentRow[]>(
        'p.id',
        'p.amount',
        'p.method',
        'p.status',
        'p.paid_at',
        'p.recorded_by',
        'p.gateway_payment_id',
        this.db.knex.raw(
          'COALESCE(ref.refunded_amount, 0)::text as refunded_amount',
        ),
      )
      .where('p.invoice_id', invoiceId)
      .andWhere('p.organisation_id', organisationId)
      .orderBy('p.created_at', 'desc')
      .orderBy('p.id', 'desc');
  }

  async voidInvoice(
    id: string,
    organisationId: string,
    actorBranchId: string | null,
  ): Promise<
    | { outcome: 'not_found' }
    | { outcome: 'forbidden' }
    | { outcome: 'conflict'; reason: string }
    | { outcome: 'voided'; voidedAt: Date }
  > {
    return this.db.knex.transaction(async (trx) => {
      const invoice = await trx<InvoiceRow>('payment.invoices')
        .select('id', 'branch_id', 'voided_at')
        .where({ id, organisation_id: organisationId })
        .forUpdate()
        .first();

      if (!invoice) {
        return { outcome: 'not_found' };
      }
      if (actorBranchId && actorBranchId !== invoice.branch_id) {
        return { outcome: 'forbidden' };
      }
      if (invoice.voided_at) {
        return { outcome: 'voided', voidedAt: invoice.voided_at };
      }

      const conflictCheck = await trx.raw<{ rows: Array<{ reason: string }> }>(
        `SELECT
           CASE
             WHEN EXISTS (SELECT 1 FROM payment.payments WHERE invoice_id = ? AND status IN (1, 2, 3))
               THEN 'Invoice has pending, authorized, or successful payments'
             WHEN EXISTS (SELECT 1 FROM payment.refunds r JOIN payment.payments p ON p.id = r.payment_id WHERE p.invoice_id = ? AND r.status = 1)
               THEN 'Invoice has pending refund operations'
             WHEN EXISTS (SELECT 1 FROM payment.payment_orders WHERE invoice_id = ? AND status IN (1, 2))
               THEN 'Invoice has an active payment order'
             ELSE NULL
           END AS reason`,
        [id, id, id],
      );

      const reason = conflictCheck.rows[0]?.reason;
      if (reason) {
        return { outcome: 'conflict', reason };
      }

      const [updated] = await trx<InvoiceRow>('payment.invoices')
        .where({ id, organisation_id: organisationId })
        .update({ voided_at: trx.fn.now() })
        .returning(['voided_at']);

      return { outcome: 'voided', voidedAt: updated.voided_at as Date };
    });
  }
}
