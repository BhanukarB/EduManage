import { SetMetadata } from '@nestjs/common';

export enum Permission {
  PAYMENT_FEE_RULE_MANAGE = 'payment_fee_rule_manage',
  PAYMENT_FEE_RULE_READ = 'payment_fee_rule_read',
  PAYMENT_INVOICE_CREATE = 'payment_invoice_create',
  PAYMENT_INVOICE_READ = 'payment_invoice_read',
  PAYMENT_INVOICE_VOID = 'payment_invoice_void',
  PAYMENT_COLLECT = 'payment_collect',
  PAYMENT_TRANSACTION_READ = 'payment_transaction_read',
  PAYMENT_REMINDER_SEND = 'payment_reminder_send',
}

export const PERMISSIONS_METADATA_KEY = 'payment-permissions';
export const PUBLIC_METADATA_KEY = 'payment-public';

export const RequirePermissions = (
  ...permissions: Permission[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_METADATA_KEY, permissions);

export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(PUBLIC_METADATA_KEY, true);
