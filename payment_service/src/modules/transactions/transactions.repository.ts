import { Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { Database } from '../common/database';

export interface PaymentTransactionRow {
  id: string;
  organisation_id: string;
  invoice_id: string;
  payment_order_id: string | null;
  gateway_payment_id: string | null;
  amount: string;
  method: number;
  status: number;
  reference_number: string | null;
  recorded_by: string | null;
  paid_at: Date | null;
  created_at: Date;
  idempotency_key: string | null;
}

export interface TransactionListRow extends PaymentTransactionRow {
  student_id: string;
  branch_id: string;
  description: string;
  billing_month: Date | string | null;
  refunded_amount: string;
  full_count?: string;
}

export interface RefundSummaryRow {
  id: string;
  payment_id: string;
  amount: string;
  reason: string;
  method: number;
  status: number;
  refunded_at: Date | null;
}

export interface ListTransactionsFilter {
  organisationId: string;
  branchId?: string;
  studentId?: string;
  allowedStudentIds?: string[];
  invoiceId?: string;
  method?: number;
  status?: number;
  paidFrom?: string;
  paidTo?: string;
  page: number;
  limit: number;
}

@Injectable()
export class TransactionsRepository {
  constructor(private readonly db: Database) {}

  async list(
    filter: ListTransactionsFilter,
  ): Promise<{ items: TransactionListRow[]; total: number }> {
    if (filter.allowedStudentIds && filter.allowedStudentIds.length === 0) {
      return { items: [], total: 0 };
    }

    const applyTxFilters = (q: Knex.QueryBuilder): void => {
      q.where('p.organisation_id', filter.organisationId);
      if (filter.branchId) q.andWhere('i.branch_id', filter.branchId);
      if (filter.studentId) q.andWhere('i.student_id', filter.studentId);
      if (filter.allowedStudentIds) {
        q.whereIn('i.student_id', filter.allowedStudentIds);
      }
      if (filter.invoiceId) q.andWhere('p.invoice_id', filter.invoiceId);
      if (filter.method !== undefined) {
        q.andWhere('p.method', filter.method);
      }
      if (filter.status !== undefined) {
        q.andWhere('p.status', filter.status);
      }
      if (filter.paidFrom) q.andWhere('p.paid_at', '>=', filter.paidFrom);
      if (filter.paidTo) q.andWhere('p.paid_at', '<=', filter.paidTo);
    };

    const items = await this.db.knex
      .with('scoped_tx', (qb: Knex.QueryBuilder) => {
        void qb
          .from('payment.payments as p')
          .join('payment.invoices as i', 'i.id', 'p.invoice_id')
          .select(
            'p.id',
            'p.organisation_id',
            'p.invoice_id',
            'p.payment_order_id',
            'p.gateway_payment_id',
            'p.amount',
            'p.method',
            'p.status',
            'p.reference_number',
            'p.recorded_by',
            'p.paid_at',
            'p.created_at',
            'p.idempotency_key',
            'i.student_id',
            'i.branch_id',
            'i.description',
            'i.billing_month',
          )
          .modify(applyTxFilters);
      })
      .with('ref', (qb: Knex.QueryBuilder) => {
        void qb
          .from('payment.refunds as r')
          .select('r.payment_id')
          .sum('r.amount as refunded_amount')
          .where('r.status', 2)
          .whereIn('r.payment_id', this.db.knex('scoped_tx').select('id'))
          .groupBy('r.payment_id');
      })
      .from('scoped_tx as t')
      .leftJoin('ref', 'ref.payment_id', 't.id')
      .select<TransactionListRow[]>(
        't.*',
        this.db.knex.raw(
          'COALESCE(ref.refunded_amount, 0)::text as refunded_amount',
        ),
        this.db.knex.raw('COUNT(*) OVER()::text as full_count'),
      )
      .orderByRaw('t.paid_at DESC NULLS LAST')
      .orderBy('t.created_at', 'desc')
      .orderBy('t.id', 'desc')
      .limit(filter.limit)
      .offset((filter.page - 1) * filter.limit);

    let total = items.length > 0 ? Number(items[0].full_count ?? 0) : 0;
    if (items.length === 0 && filter.page > 1) {
      const countRow = await this.db
        .knex('payment.payments as p')
        .join('payment.invoices as i', 'i.id', 'p.invoice_id')
        .modify(applyTxFilters)
        .count<{ count: string }[]>('* as count')
        .first();
      total = Number(countRow?.count ?? 0);
    }

    return { items, total };
  }

  async findById(
    id: string,
    organisationId: string,
  ): Promise<TransactionListRow | undefined> {
    const refundedSubquery = this.db
      .knex('payment.refunds as r')
      .select('r.payment_id')
      .sum<{ refunded_amount: string }>('r.amount as refunded_amount')
      .where('r.status', 2)
      .andWhere('r.payment_id', id)
      .groupBy('r.payment_id')
      .as('ref');

    return this.db
      .knex('payment.payments as p')
      .join('payment.invoices as i', 'i.id', 'p.invoice_id')
      .leftJoin(refundedSubquery, 'ref.payment_id', 'p.id')
      .select<TransactionListRow[]>(
        'p.id',
        'p.organisation_id',
        'p.invoice_id',
        'p.payment_order_id',
        'p.gateway_payment_id',
        'p.amount',
        'p.method',
        'p.status',
        'p.reference_number',
        'p.recorded_by',
        'p.paid_at',
        'p.created_at',
        'p.idempotency_key',
        'i.student_id',
        'i.branch_id',
        'i.description',
        'i.billing_month',
        this.db.knex.raw(
          'COALESCE(ref.refunded_amount, 0)::text as refunded_amount',
        ),
      )
      .where('p.id', id)
      .andWhere('p.organisation_id', organisationId)
      .first();
  }

  async findRefundsForPayment(paymentId: string): Promise<RefundSummaryRow[]> {
    return this.db
      .knex<RefundSummaryRow>('payment.refunds')
      .select(
        'id',
        'payment_id',
        'amount',
        'reason',
        'method',
        'status',
        'refunded_at',
      )
      .where({ payment_id: paymentId })
      .orderBy('created_at', 'desc');
  }
}
