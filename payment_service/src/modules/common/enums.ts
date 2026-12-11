import { InternalServerErrorException } from '@nestjs/common';

export enum PaymentMethodCode {
  UPI = 1,
  CASH = 2,
  CREDIT_CARD = 3,
  DEBIT_CARD = 4,
  BANK_TRANSFER = 5,
  CHEQUE = 6,
  NET_BANKING = 7,
  WALLET = 8,
  OTHER = 9,
  CARD = 10,
}

export enum PaymentStatusCode {
  PENDING = 1,
  AUTHORIZED = 2,
  SUCCESS = 3,
  FAILED = 4,
  CANCELLED = 5,
}

export enum RefundStatusCode {
  PENDING = 1,
  PROCESSED = 2,
  FAILED = 3,
}

export enum OrderStatusCode {
  PENDING = 1,
  OPEN = 2,
  PAID = 3,
  CLOSED = 4,
}

export type PaymentStatusLabel =
  'PENDING' | 'AUTHORIZED' | 'SUCCESS' | 'FAILED' | 'CANCELLED';

export type RefundStatusLabel = 'PENDING' | 'PROCESSED' | 'FAILED';

export const PAYMENT_STATUS_TO_CODE: Record<
  PaymentStatusLabel,
  PaymentStatusCode
> = {
  PENDING: PaymentStatusCode.PENDING,
  AUTHORIZED: PaymentStatusCode.AUTHORIZED,
  SUCCESS: PaymentStatusCode.SUCCESS,
  FAILED: PaymentStatusCode.FAILED,
  CANCELLED: PaymentStatusCode.CANCELLED,
};

export const PAYMENT_CODE_TO_STATUS: Record<number, PaymentStatusLabel> = {
  [PaymentStatusCode.PENDING]: 'PENDING',
  [PaymentStatusCode.AUTHORIZED]: 'AUTHORIZED',
  [PaymentStatusCode.SUCCESS]: 'SUCCESS',
  [PaymentStatusCode.FAILED]: 'FAILED',
  [PaymentStatusCode.CANCELLED]: 'CANCELLED',
};

export const REFUND_CODE_TO_STATUS: Record<number, RefundStatusLabel> = {
  [RefundStatusCode.PENDING]: 'PENDING',
  [RefundStatusCode.PROCESSED]: 'PROCESSED',
  [RefundStatusCode.FAILED]: 'FAILED',
};

export const PAYMENT_METHOD_LABELS: Record<number, string> = {
  [PaymentMethodCode.UPI]: 'UPI',
  [PaymentMethodCode.CASH]: 'Cash',
  [PaymentMethodCode.CREDIT_CARD]: 'Credit Card',
  [PaymentMethodCode.DEBIT_CARD]: 'Debit Card',
  [PaymentMethodCode.BANK_TRANSFER]: 'Bank Transfer',
  [PaymentMethodCode.CHEQUE]: 'Cheque',
  [PaymentMethodCode.NET_BANKING]: 'Net Banking',
  [PaymentMethodCode.WALLET]: 'Wallet',
  [PaymentMethodCode.OTHER]: 'Other',
  [PaymentMethodCode.CARD]: 'Card',
};

export function toSafePaise(value: string | number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new InternalServerErrorException(
      'Monetary value exceeds safe integer range',
    );
  }
  return num;
}

export function parseOptionalBoolean(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
}

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}
