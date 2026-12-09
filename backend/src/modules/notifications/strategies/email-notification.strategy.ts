import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { NotificationChannel } from '../enums/notification.enum';
import {
  EMAIL_PROVIDER,
  EmailChannelPayload,
  EmailProvider,
  InlineEmailAttachment,
  NotificationDeliveryResult,
  NotificationSendInput,
  NotificationStrategy,
  NotificationTemplateContent,
  NotificationTemplateData,
  RateLimitConfig,
  RenderedNotificationContent,
} from '../interfaces/notification.interface';
import { renderNotificationTemplateContent } from '../templates/template-interpolation';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_RATE_LIMIT_MAX = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

@Injectable()
export class EmailNotificationStrategy implements NotificationStrategy {
  readonly channel = NotificationChannel.EMAIL;

  constructor(@Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider) {}

  getRateLimitConfig(): RateLimitConfig {
    const maxRequests = Number(process.env.EMAIL_RATE_LIMIT_MAX) || DEFAULT_RATE_LIMIT_MAX;
    const windowMs = Number(process.env.EMAIL_RATE_LIMIT_WINDOW_MS) || DEFAULT_RATE_LIMIT_WINDOW_MS;
    return { maxRequests, windowMs };
  }

  validate(input: NotificationSendInput): void {
    const address = input.recipientAddress?.trim();
    if (!address || !EMAIL_REGEX.test(address)) {
      throw new BadRequestException(`Invalid email recipient address: "${input.recipientAddress ?? ''}"`);
    }

    const payload = this.extractPayload(input.payload);
    const subject = payload.subject?.trim() || input.title?.trim();
    if (!subject) {
      throw new BadRequestException('Email notification requires a non-empty title or payload.subject');
    }

    const hasBody = Boolean(
      payload.templateId ||
        payload.htmlBody?.trim() ||
        payload.textBody?.trim() ||
        input.message?.trim(),
    );
    if (!hasBody) {
      throw new BadRequestException('Email notification requires a non-empty message or email body');
    }

    this.validateAddressList(payload.cc, 'cc');
    this.validateAddressList(payload.bcc, 'bcc');
    this.validateAddressList(payload.replyTo, 'replyTo');
  }

  renderTemplate(
    template: NotificationTemplateContent,
    data?: NotificationTemplateData,
  ): RenderedNotificationContent {
    return renderNotificationTemplateContent(template, data);
  }

  async send(input: NotificationSendInput): Promise<NotificationDeliveryResult> {
    this.validate(input);
    const payload = this.extractPayload(input.payload);
    const subject = payload.subject?.trim() || input.title.trim();
    const textBody = payload.textBody ?? (payload.htmlBody ? undefined : input.message);

    return this.emailProvider.sendEmail({
      to: input.recipientAddress.trim(),
      subject,
      textBody,
      htmlBody: payload.htmlBody,
      replyTo: payload.replyTo,
      cc: payload.cc,
      bcc: payload.bcc,
      inlineAttachments: payload.inlineAttachments,
      templateId: payload.templateId,
      templateVariables: payload.templateVariables,
    });
  }

  private extractPayload(raw?: Record<string, unknown>): EmailChannelPayload {
    if (!raw) {
      return {};
    }
    return {
      subject: typeof raw.subject === 'string' ? raw.subject : undefined,
      htmlBody: typeof raw.htmlBody === 'string' ? raw.htmlBody : undefined,
      textBody: typeof raw.textBody === 'string' ? raw.textBody : undefined,
      replyTo: Array.isArray(raw.replyTo) ? raw.replyTo.filter((v): v is string => typeof v === 'string') : undefined,
      cc: Array.isArray(raw.cc) ? raw.cc.filter((v): v is string => typeof v === 'string') : undefined,
      bcc: Array.isArray(raw.bcc) ? raw.bcc.filter((v): v is string => typeof v === 'string') : undefined,
      inlineAttachments: Array.isArray(raw.inlineAttachments)
        ? raw.inlineAttachments.filter(
            (v): v is InlineEmailAttachment =>
              typeof v === 'object' &&
              v !== null &&
              typeof (v as InlineEmailAttachment).cid === 'string' &&
              Buffer.isBuffer((v as InlineEmailAttachment).content),
          )
        : undefined,
      templateId:
        typeof raw.templateId === 'number' && Number.isInteger(raw.templateId) && raw.templateId > 0
          ? raw.templateId
          : undefined,
      templateVariables: this.extractTemplateVariables(raw.templateVariables),
    };
  }

  private extractTemplateVariables(raw: unknown): NotificationTemplateData | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return undefined;
    }
    const entries: Array<[string, string | number | boolean]> = [];
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        entries.push([key, value]);
      }
    }
    return entries.length ? Object.fromEntries(entries) : undefined;
  }

  private validateAddressList(addresses: string[] | undefined, field: string): void {
    if (!addresses) {
      return;
    }
    for (const addr of addresses) {
      if (!EMAIL_REGEX.test(addr.trim())) {
        throw new BadRequestException(`Invalid email in ${field}: "${addr}"`);
      }
    }
  }
}
