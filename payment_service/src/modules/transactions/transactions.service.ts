import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type Actor,
  assertBranchAccess,
  isStaffActor,
  resolveAllowedStudentIds,
} from '../common/auth.guard';
import { config } from '../common/config';
import { Database } from '../common/database';
import { newUuidV7, todayInTimezone } from '../common/id';
import { RbacRepository } from '../common/rbac.repository';
import {
  computeInvoiceMetrics,
  fetchInvoiceTotalsInTrx,
  formatDateOnly,
} from '../invoices/invoice-calculations';
import type { InvoiceRow } from '../invoices/invoices.repository';
import {
  ListTransactionsQueryDto,
  RecordManualPaymentDto,
  type TransactionFilterStatus,
} from './dtos/transaction.dto';
import { generateReceiptPdf } from './receipt-pdf';
import {
  type PaymentTransactionRow,
  type TransactionListRow,
  TransactionsRepository,
} from './transactions.repository';

export interface ManualPaymentResponse {
  id: string;
  invoice_id: string;
  amount: number;
  method: number;
  status: 'SUCCESS';
  reference_number: string | null;
  paid_at: string;
  recorded_by: string;
  invoice_status: 'PAID';
  outstanding_amount: 0;
}

export interface TransactionListItem {
  id: string;
  invoice_id: string;
  student_id: string;
  description: string;
  amount: number;
  method: number;
  status: TransactionFilterStatus;
  paid_at: string | null;
  refunded_amount: number;
}

export interface PaginatedTransactionsResponse {
  items: TransactionListItem[];
  page: number;
  limit: number;
  total: number;
}

export interface TransactionDetailResponse {
  id: string;
  invoice_id: string;
  student_id: string;
  description: string;
  billing_month: string | null;
  amount: number;
  method: number;
  source: 'MANUAL' | 'GATEWAY';
  status: TransactionFilterStatus;
  reference_number: string | null;
  paid_at: string | null;
  recorded_by?: string | null;
  gateway_payment_id?: string | null;
  refunded_amount: number;
  refunds: Array<{
    id: string;
    payment_id: string;
    amount: number;
    reason: string;
    method: number;
    status: 'PENDING' | 'PROCESSED' | 'FAILED';
    refunded_at: string | null;
  }>;
}

const STATUS_TO_CODE: Record<TransactionFilterStatus, number> = {
  PENDING: 1,
  AUTHORIZED: 2,
  SUCCESS: 3,
  FAILED: 4,
  CANCELLED: 5,
};

const CODE_TO_STATUS: Record<number, TransactionFilterStatus> = {
  1: 'PENDING',
  2: 'AUTHORIZED',
  3: 'SUCCESS',
  4: 'FAILED',
  5: 'CANCELLED',
};

const REFUND_STATUS_LABELS: Record<number, 'PENDING' | 'PROCESSED' | 'FAILED'> =
  {
    1: 'PENDING',
    2: 'PROCESSED',
    3: 'FAILED',
  };

const METHOD_LABELS: Record<number, string> = {
  1: 'UPI',
  2: 'Cash',
  3: 'Credit Card',
  4: 'Debit Card',
  5: 'Bank Transfer',
  6: 'Cheque',
  7: 'Net Banking',
  8: 'Wallet',
  9: 'Other',
  10: 'Card',
};

@Injectable()
export class TransactionsService {
  constructor(
    private readonly db: Database,
    private readonly transactionsRepo: TransactionsRepository,
    private readonly rbac: RbacRepository,
  ) {}

  async recordManualPayment(
    actor: Actor,
    dto: RecordManualPaymentDto,
    idempotencyKey: string,
  ): Promise<ManualPaymentResponse> {
    const normalizedRef = dto.reference_number?.trim() || null;
    if ((dto.method === 1 || dto.method === 5) && !normalizedRef) {
      throw new BadRequestException(
        'reference_number is required for UPI and bank transfer payments',
      );
    }

    return this.db.knex.transaction(async (trx) => {
      const existingByKey = await trx<PaymentTransactionRow>('payment.payments')
        .select('*')
        .where({
          organisation_id: actor.organisationId,
          idempotency_key: idempotencyKey,
        })
        .first();

      if (existingByKey) {
        const samePaidAt =
          existingByKey.paid_at !== null &&
          existingByKey.paid_at.getTime() === new Date(dto.paid_at).getTime();
        const samePayload =
          existingByKey.invoice_id === dto.invoice_id &&
          existingByKey.method === dto.method &&
          Number(existingByKey.amount) === dto.amount &&
          (existingByKey.reference_number ?? null) === normalizedRef &&
          samePaidAt;

        if (!samePayload) {
          throw new ConflictException(
            'Idempotency-Key already used with different payment parameters',
          );
        }

        return {
          id: existingByKey.id,
          invoice_id: existingByKey.invoice_id,
          amount: Number(existingByKey.amount),
          method: existingByKey.method,
          status: 'SUCCESS',
          reference_number: existingByKey.reference_number,
          paid_at: (existingByKey.paid_at as Date).toISOString(),
          recorded_by: existingByKey.recorded_by ?? actor.userId,
          invoice_status: 'PAID',
          outstanding_amount: 0,
        };
      }

      const invoice = await trx<InvoiceRow>('payment.invoices')
        .select(
          'id',
          'organisation_id',
          'branch_id',
          'student_id',
          'amount',
          'due_date',
          'voided_at',
        )
        .where({ id: dto.invoice_id, organisation_id: actor.organisationId })
        .forUpdate()
        .first();

      if (!invoice) {
        throw new NotFoundException(`Invoice ${dto.invoice_id} not found`);
      }
      assertBranchAccess(actor, invoice.branch_id);

      if (invoice.voided_at !== null) {
        throw new ConflictException('Cannot record payment on voided invoice');
      }

      const conflictCheck = await trx.raw<{ rows: Array<{ reason: string }> }>(
        `SELECT
           CASE
             WHEN EXISTS (SELECT 1 FROM payment.payment_orders WHERE invoice_id = ? AND status IN (1, 2))
               THEN 'Invoice has an active gateway payment order'
             WHEN EXISTS (SELECT 1 FROM payment.payments WHERE invoice_id = ? AND status IN (1, 2))
               THEN 'Invoice has an unresolved payment attempt'
             ELSE NULL
           END AS reason`,
        [invoice.id, invoice.id],
      );
      if (conflictCheck.rows[0]?.reason) {
        throw new ConflictException(conflictCheck.rows[0].reason);
      }

      const { capturedAmount, refundedAmount } = await fetchInvoiceTotalsInTrx(
        trx,
        invoice.id,
      );

      const metrics = computeInvoiceMetrics({
        amount: invoice.amount,
        capturedAmount,
        refundedAmount,
        dueDate: invoice.due_date,
        voidedAt: invoice.voided_at,
        todayDate: todayInTimezone(config.PAYMENT_TIMEZONE),
      });

      if (metrics.outstanding_amount === 0) {
        throw new ConflictException('Invoice is already paid');
      }
      if (dto.amount !== metrics.outstanding_amount) {
        throw new BadRequestException(
          `Payment amount must equal outstanding balance (${metrics.outstanding_amount} paise)`,
        );
      }

      if ((dto.method === 1 || dto.method === 5) && normalizedRef) {
        const dupRef = await trx('payment.payments')
          .select<{ id: string }>('id')
          .where({
            organisation_id: actor.organisationId,
            method: dto.method,
            reference_number: normalizedRef,
          })
          .whereNull('payment_order_id')
          .first();
        if (dupRef) {
          throw new ConflictException(
            'A manual payment with this reference number already exists',
          );
        }
      }

      const paymentId = newUuidV7();
      const paidAtDate = new Date(dto.paid_at);

      const [inserted] = await trx<PaymentTransactionRow>('payment.payments')
        .insert({
          id: paymentId,
          organisation_id: actor.organisationId,
          invoice_id: invoice.id,
          payment_order_id: null,
          gateway_payment_id: null,
          amount: String(dto.amount),
          method: dto.method,
          status: 3,
          reference_number: normalizedRef,
          recorded_by: actor.userId,
          paid_at: paidAtDate,
          idempotency_key: idempotencyKey,
        })
        .returning('*');

      await trx('payment.payment_events').insert({
        id: newUuidV7(),
        organisation_id: actor.organisationId,
        entity_id: paymentId,
        event_type: 'payment.succeeded',
        event_version: 1,
        payload: {
          payment_id: paymentId,
          invoice_id: invoice.id,
          student_id: invoice.student_id,
          branch_id: invoice.branch_id,
          amount: dto.amount,
          method: dto.method,
          source: 'MANUAL',
          recorded_by: actor.userId,
          paid_at: paidAtDate.toISOString(),
        },
      });

      return {
        id: inserted.id,
        invoice_id: inserted.invoice_id,
        amount: Number(inserted.amount),
        method: inserted.method,
        status: 'SUCCESS',
        reference_number: inserted.reference_number,
        paid_at: (inserted.paid_at as Date).toISOString(),
        recorded_by: inserted.recorded_by as string,
        invoice_status: 'PAID',
        outstanding_amount: 0,
      };
    });
  }

  async list(
    actor: Actor,
    query: ListTransactionsQueryDto,
  ): Promise<PaginatedTransactionsResponse> {
    if (query.branch_id) {
      assertBranchAccess(actor, query.branch_id);
    }
    const allowedStudentIds = await resolveAllowedStudentIds(
      actor,
      this.rbac,
      query.student_id,
    );

    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const effectiveBranchId = query.branch_id ?? actor.branchId ?? undefined;

    const { items, total } = await this.transactionsRepo.list({
      organisationId: actor.organisationId,
      branchId: effectiveBranchId,
      studentId: query.student_id,
      allowedStudentIds,
      invoiceId: query.invoice_id,
      method: query.method,
      status: query.status ? STATUS_TO_CODE[query.status] : undefined,
      paidFrom: query.paid_from,
      paidTo: query.paid_to,
      page,
      limit,
    });

    return {
      items: items.map((row) => ({
        id: row.id,
        invoice_id: row.invoice_id,
        student_id: row.student_id,
        description: row.description,
        amount: Number(row.amount),
        method: row.method,
        status: CODE_TO_STATUS[row.status] ?? 'PENDING',
        paid_at: row.paid_at ? row.paid_at.toISOString() : null,
        refunded_amount: Number(row.refunded_amount),
      })),
      page,
      limit,
      total,
    };
  }

  private async getAuthorizedTransaction(
    actor: Actor,
    id: string,
  ): Promise<{ row: TransactionListRow; isStaff: boolean }> {
    const row = await this.transactionsRepo.findById(id, actor.organisationId);
    if (!row) {
      throw new NotFoundException(`Transaction ${id} not found`);
    }

    if (isStaffActor(actor)) {
      assertBranchAccess(actor, row.branch_id);
      return { row, isStaff: true };
    }

    const allowed = await resolveAllowedStudentIds(actor, this.rbac);
    if (!allowed || !allowed.includes(row.student_id)) {
      throw new ForbiddenException('You cannot access this transaction');
    }
    return { row, isStaff: false };
  }

  async getById(actor: Actor, id: string): Promise<TransactionDetailResponse> {
    const { row, isStaff } = await this.getAuthorizedTransaction(actor, id);
    const refundRows = await this.transactionsRepo.findRefundsForPayment(
      row.id,
    );

    const response: TransactionDetailResponse = {
      id: row.id,
      invoice_id: row.invoice_id,
      student_id: row.student_id,
      description: row.description,
      billing_month: row.billing_month
        ? formatDateOnly(row.billing_month)
        : null,
      amount: Number(row.amount),
      method: row.method,
      source: row.payment_order_id === null ? 'MANUAL' : 'GATEWAY',
      status: CODE_TO_STATUS[row.status] ?? 'PENDING',
      reference_number: row.reference_number,
      paid_at: row.paid_at ? row.paid_at.toISOString() : null,
      refunded_amount: Number(row.refunded_amount),
      refunds: refundRows.map((r) => ({
        id: r.id,
        payment_id: r.payment_id,
        amount: Number(r.amount),
        reason: r.reason,
        method: r.method,
        status: REFUND_STATUS_LABELS[r.status] ?? 'PENDING',
        refunded_at: r.refunded_at ? r.refunded_at.toISOString() : null,
      })),
    };

    if (isStaff) {
      response.recorded_by = row.recorded_by;
      response.gateway_payment_id = row.gateway_payment_id;
    }

    return response;
  }

  async getReceiptPdf(actor: Actor, id: string): Promise<Buffer> {
    const { row } = await this.getAuthorizedTransaction(actor, id);
    if (row.status !== 3) {
      throw new ConflictException(
        'Receipt is only available for successful payments',
      );
    }

    const [orgName, studentNames] = await Promise.all([
      this.rbac.getOrganisationName(actor.organisationId),
      this.rbac.getStudentNames([row.student_id]),
    ]);

    return generateReceiptPdf({
      receiptNumber: `RCP-${row.id.slice(0, 8).toUpperCase()}`,
      organisationName: orgName,
      studentName: studentNames.get(row.student_id) ?? 'Student',
      description: row.description,
      billingMonth: row.billing_month
        ? formatDateOnly(row.billing_month)
        : null,
      amountPaise: Number(row.amount),
      refundedPaise: Number(row.refunded_amount),
      methodLabel: METHOD_LABELS[row.method] ?? 'Other',
      referenceNumber: row.reference_number,
      paidAtIso: (row.paid_at ?? row.created_at).toISOString(),
      paymentId: row.id,
    });
  }
}
