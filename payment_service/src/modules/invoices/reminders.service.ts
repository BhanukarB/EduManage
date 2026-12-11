import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Actor, assertBranchAccess } from '../common/auth.guard';
import { config } from '../common/config';
import { Database } from '../common/database';
import { newUuidV7, todayInTimezone } from '../common/id';
import { RbacRepository } from '../common/rbac.repository';
import {
  computeInvoiceMetrics,
  fetchInvoiceTotalsInTrx,
  formatDateOnly,
} from './invoice-calculations';
import type { InvoiceRow } from './invoices.repository';

export interface QueueReminderResponse {
  reminder_id: string;
  invoice_id: string;
  status: 'QUEUED';
  channels: ['IN_APP', 'EMAIL'];
}

interface PaymentEventRow {
  id: string;
  organisation_id: string;
  entity_id: string;
  event_type: string;
  payload: {
    idempotency_key?: string;
    channels?: ['IN_APP', 'EMAIL'];
  };
  created_at: Date;
}

@Injectable()
export class RemindersService {
  constructor(
    private readonly db: Database,
    private readonly rbac: RbacRepository,
  ) {}

  async queueReminder(
    actor: Actor,
    invoiceId: string,
    idempotencyKey: string,
  ): Promise<QueueReminderResponse> {
    return this.db.knex.transaction(async (trx) => {
      const invoice = await trx<InvoiceRow>('payment.invoices')
        .select(
          'id',
          'organisation_id',
          'branch_id',
          'student_id',
          'description',
          'amount',
          'due_date',
          'voided_at',
        )
        .where({ id: invoiceId, organisation_id: actor.organisationId })
        .forUpdate()
        .first();

      if (!invoice) {
        throw new NotFoundException(`Invoice ${invoiceId} not found`);
      }
      assertBranchAccess(actor, invoice.branch_id);

      const existingByKey = await trx<PaymentEventRow>('payment.payment_events')
        .select('id', 'entity_id', 'payload', 'created_at')
        .where({
          organisation_id: actor.organisationId,
          event_type: 'payment.reminder.requested',
        })
        .whereRaw("payload->>'idempotency_key' = ?", [idempotencyKey])
        .first();

      if (existingByKey) {
        if (existingByKey.entity_id !== invoiceId) {
          throw new ConflictException(
            'Idempotency-Key already used for a different invoice',
          );
        }
        return {
          reminder_id: existingByKey.id,
          invoice_id: invoiceId,
          status: 'QUEUED',
          channels: ['IN_APP', 'EMAIL'],
        };
      }

      if (invoice.voided_at !== null) {
        throw new ConflictException(
          'Cannot send reminder for a voided invoice',
        );
      }

      const { capturedAmount, refundedAmount } = await fetchInvoiceTotalsInTrx(
        trx,
        invoiceId,
      );

      const metrics = computeInvoiceMetrics({
        amount: invoice.amount,
        capturedAmount,
        refundedAmount,
        dueDate: invoice.due_date,
        voidedAt: invoice.voided_at,
        todayDate: todayInTimezone(config.PAYMENT_TIMEZONE),
      });

      if (metrics.outstanding_amount <= 0) {
        throw new ConflictException('Invoice is already paid');
      }

      const cooldownCutoff = new Date(
        Date.now() - config.PAYMENT_REMINDER_COOLDOWN_MINUTES * 60_000,
      );
      const recentReminder = await trx<PaymentEventRow>(
        'payment.payment_events',
      )
        .select('id', 'created_at')
        .where({
          organisation_id: actor.organisationId,
          entity_id: invoiceId,
          event_type: 'payment.reminder.requested',
        })
        .andWhere('created_at', '>=', cooldownCutoff)
        .first();

      if (recentReminder) {
        throw new HttpException(
          'Reminder was recently queued for this invoice',
          429,
        );
      }

      const recipients = await this.rbac.getReminderRecipients(
        invoice.student_id,
      );

      const eventId = newUuidV7();
      await trx('payment.payment_events').insert({
        id: eventId,
        organisation_id: actor.organisationId,
        entity_id: invoiceId,
        event_type: 'payment.reminder.requested',
        event_version: 1,
        payload: {
          idempotency_key: idempotencyKey,
          invoice_id: invoiceId,
          branch_id: invoice.branch_id,
          student_id: invoice.student_id,
          description: invoice.description,
          outstanding_amount: metrics.outstanding_amount,
          due_date: formatDateOnly(invoice.due_date),
          channels: ['IN_APP', 'EMAIL'],
          requested_by: actor.userId,
          recipients,
        },
      });

      return {
        reminder_id: eventId,
        invoice_id: invoiceId,
        status: 'QUEUED',
        channels: ['IN_APP', 'EMAIL'],
      };
    });
  }
}
