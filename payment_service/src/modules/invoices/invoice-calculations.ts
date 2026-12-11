import type { Knex } from 'knex';
import { toSafePaise } from '../common/enums';

export type DerivedInvoiceStatus = 'PAID' | 'UNPAID' | 'VOID';

export interface DerivedInvoiceMetrics {
  amount: number;
  net_paid: number;
  outstanding_amount: number;
  overpaid_amount: number;
  status: DerivedInvoiceStatus;
  is_overdue: boolean;
}

export function formatDateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeInvoiceMetrics(input: {
  amount: number | string;
  capturedAmount: number | string;
  refundedAmount: number | string;
  dueDate: Date | string;
  voidedAt: Date | string | null;
  todayDate: string;
}): DerivedInvoiceMetrics {
  const amount = toSafePaise(input.amount);
  const captured = toSafePaise(input.capturedAmount);
  const refunded = toSafePaise(input.refundedAmount);
  const netPaid = toSafePaise(captured - refunded);
  const outstandingAmount = toSafePaise(Math.max(0, amount - netPaid));
  const overpaidAmount = toSafePaise(Math.max(0, netPaid - amount));
  const isVoided = input.voidedAt !== null;
  const status: DerivedInvoiceStatus = isVoided
    ? 'VOID'
    : outstandingAmount === 0
      ? 'PAID'
      : 'UNPAID';
  const dueDateStr = formatDateOnly(input.dueDate);
  const isOverdue =
    !isVoided && outstandingAmount > 0 && dueDateStr < input.todayDate;

  return {
    amount,
    net_paid: netPaid,
    outstanding_amount: outstandingAmount,
    overpaid_amount: overpaidAmount,
    status,
    is_overdue: isOverdue,
  };
}

export async function fetchInvoiceTotalsInTrx(
  trx: Knex.Transaction,
  invoiceId: string,
): Promise<{ capturedAmount: string; refundedAmount: string }> {
  const row = await trx.raw<{
    rows: Array<{ captured_amount: string; refunded_amount: string }>;
  }>(
    `SELECT
       COALESCE((SELECT SUM(p.amount) FROM payment.payments p WHERE p.invoice_id = ? AND p.status = 3), 0) AS captured_amount,
       COALESCE((SELECT SUM(r.amount) FROM payment.refunds r JOIN payment.payments p ON p.id = r.payment_id WHERE p.invoice_id = ? AND p.status = 3 AND r.status = 2), 0) AS refunded_amount`,
    [invoiceId, invoiceId],
  );

  return {
    capturedAmount: row.rows[0]?.captured_amount ?? '0',
    refundedAmount: row.rows[0]?.refunded_amount ?? '0',
  };
}
