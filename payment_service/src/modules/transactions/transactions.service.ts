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
import {
  PAYMENT_CODE_TO_STATUS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_TO_CODE,
  PaymentMethodCode,
  PaymentStatusCode,
  type PaymentStatusLabel,
  REFUND_CODE_TO_STATUS,
  type RefundStatusLabel,
  toSafePaise,
} from '../common/enums';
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
  status: PaymentStatusLabel;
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
  status: PaymentStatusLabel;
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
    status: RefundStatusLabel;
    refunded_at: string | null;
  }>;
}

function getPgErrorInfo(error: unknown): {
  code?: string;
  constraint?: string;
} {
  if (typeof error !== 'object' || error === null) return {};
  const err = error as { code?: string; constraint?: string };
  return { code: err.code, constraint: err.constraint };
}

function assertMatchingIdempotentPayment(
  existing: PaymentTransactionRow,
  dto: RecordManualPaymentDto,
  normalizedRef: string | null,
  fallbackActorId: string,
): ManualPaymentResponse {
  const samePaidAt =
    existing.paid_at !== null &&
    existing.paid_at.getTime() === new Date(dto.paid_at).getTime();
  const samePayload =
    existing.invoice_id === dto.invoice_id &&
    existing.method === Number(dto.method) &&
    toSafePaise(existing.amount) === dto.amount &&
    (existing.reference_number ?? null) === normalizedRef &&
    samePaidAt;

  if (!samePayload) {
    throw new ConflictException(
      'Idempotency-Key already used with different payment parameters',
    );
  }

  return {
    id: existing.id,
    invoice_id: existing.invoice_id,
    amount: toSafePaise(existing.amount),
    method: existing.method,
    status: 'SUCCESS',
    reference_number: existing.reference_number,
    paid_at: (existing.paid_at as Date).toISOString(),
    recorded_by: existing.recorded_by ?? fallbackActorId,
    invoice_status: 'PAID',
    outstanding_amount: 0,
  };
}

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
    const rawRef = dto.reference_number?.trim() || null;
    const isReliableRefMethod =
      dto.method === PaymentMethodCode.UPI ||
      dto.method === PaymentMethodCode.BANK_TRANSFER;
    if (isReliableRefMethod && !rawRef) {
      throw new BadRequestException(
        'reference_number is required for UPI and bank transfer payments',
      );
    }
    const normalizedRef =
      rawRef && isReliableRefMethod ? rawRef.toUpperCase() : rawRef;

    return this.db.knex.transaction(async (trx) => {
      // 1. Fetch and lock the invoice first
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

      // 2. Validate resource ownership and branch scope
      assertBranchAccess(actor, invoice.branch_id);

      // 3. Check existing idempotency key after ownership validation
      const existingByKey = await trx<PaymentTransactionRow>('payment.payments')
        .select('*')
        .where({
          organisation_id: actor.organisationId,
          idempotency_key: idempotencyKey,
        })
        .first();

      if (existingByKey) {
        return assertMatchingIdempotentPayment(
          existingByKey,
          dto,
          normalizedRef,
          actor.userId,
        );
      }

      if (invoice.voided_at !== null) {
        throw new ConflictException('Cannot record payment on voided invoice');
      }

      // 6. Validate unresolved payment orders/attempts and outstanding balance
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

      const paymentId = newUuidV7();
      const paidAtDate = new Date(dto.paid_at);

      // 7. Record payment inside a SAVEPOINT so only payment insert 23505s roll back to it.
      let inserted: PaymentTransactionRow;
      await trx.raw('SAVEPOINT sp_insert_manual_payment');
      try {
        const [row] = await trx<PaymentTransactionRow>('payment.payments')
          .insert({
            id: paymentId,
            organisation_id: actor.organisationId,
            invoice_id: invoice.id,
            payment_order_id: null,
            gateway_payment_id: null,
            amount: String(dto.amount),
            method: dto.method,
            status: PaymentStatusCode.SUCCESS,
            reference_number: normalizedRef,
            recorded_by: actor.userId,
            paid_at: paidAtDate,
            idempotency_key: idempotencyKey,
          })
          .returning('*');
        inserted = row;
        await trx.raw('RELEASE SAVEPOINT sp_insert_manual_payment');
      } catch (error) {
        await trx.raw('ROLLBACK TO SAVEPOINT sp_insert_manual_payment');
        const pgErr = getPgErrorInfo(error);
        if (pgErr.code === '23505') {
          if (pgErr.constraint === 'uq_payments_manual_upi_bank_ref') {
            throw new ConflictException(
              'A manual payment with this reference number already exists',
            );
          }
          if (pgErr.constraint === 'payments_idempotency_key_unique') {
            const retryRow = await trx<PaymentTransactionRow>(
              'payment.payments',
            )
              .select('*')
              .where({
                organisation_id: actor.organisationId,
                idempotency_key: idempotencyKey,
              })
              .first();
            if (retryRow) {
              return assertMatchingIdempotentPayment(
                retryRow,
                dto,
                normalizedRef,
                actor.userId,
              );
            }
          }
          throw new ConflictException('Conflicting payment request');
        }
        throw error;
      }

      // Outbox failure propagates and rolls back the entire transaction atomically.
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
        amount: toSafePaise(inserted.amount),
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
      status: query.status ? PAYMENT_STATUS_TO_CODE[query.status] : undefined,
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
        amount: toSafePaise(row.amount),
        method: row.method,
        status: PAYMENT_CODE_TO_STATUS[row.status] ?? 'PENDING',
        paid_at: row.paid_at ? row.paid_at.toISOString() : null,
        refunded_amount: toSafePaise(row.refunded_amount),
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
      amount: toSafePaise(row.amount),
      method: row.method,
      source: row.payment_order_id === null ? 'MANUAL' : 'GATEWAY',
      status: PAYMENT_CODE_TO_STATUS[row.status] ?? 'PENDING',
      reference_number: row.reference_number,
      paid_at: row.paid_at ? row.paid_at.toISOString() : null,
      refunded_amount: toSafePaise(row.refunded_amount),
      refunds: refundRows.map((r) => ({
        id: r.id,
        payment_id: r.payment_id,
        amount: toSafePaise(r.amount),
        reason: r.reason,
        method: r.method,
        status: REFUND_CODE_TO_STATUS[r.status] ?? 'PENDING',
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
    if (row.status !== Number(PaymentStatusCode.SUCCESS)) {
      throw new ConflictException(
        'Receipt is only available for successful payments',
      );
    }

    const [orgName, studentNames] = await Promise.all([
      this.rbac.getOrganisationName(actor.organisationId),
      this.rbac.getStudentNames([row.student_id]),
    ]);

    return generateReceiptPdf({
      receiptNumber: `RCP-${row.id.replace(/-/g, '').toUpperCase()}`,
      organisationName: orgName,
      studentName: studentNames.get(row.student_id) ?? 'Student',
      description: row.description,
      billingMonth: row.billing_month
        ? formatDateOnly(row.billing_month)
        : null,
      amountPaise: toSafePaise(row.amount),
      refundedPaise: toSafePaise(row.refunded_amount),
      methodLabel: PAYMENT_METHOD_LABELS[row.method] ?? 'Other',
      referenceNumber: row.reference_number,
      paidAtIso: (row.paid_at ?? row.created_at).toISOString(),
      paymentId: row.id,
    });
  }
}
