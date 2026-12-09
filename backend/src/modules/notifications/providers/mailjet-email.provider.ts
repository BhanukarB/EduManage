import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Logger } from '../../../logger';
import {
  EmailProvider,
  EmailSendRequest,
  NotificationDeliveryResult,
  NotificationTemplateData,
} from '../interfaces/notification.interface';
import { NOTIFICATION_CONFIG, type NotificationConfig } from '../notifications.config';

const MAILJET_SEND_URL = 'https://api.mailjet.com/v3.1/send';
const DEFAULT_MAILJET_TIMEOUT_MS = 10_000;

interface MailjetAddress {
  Email: string;
  Name?: string;
}

interface MailjetInlineAttachment {
  ContentType: string;
  Filename: string;
  ContentID: string;
  Base64Content: string;
}

interface MailjetMessage {
  From: MailjetAddress;
  To: MailjetAddress[];
  Cc?: MailjetAddress[];
  Bcc?: MailjetAddress[];
  ReplyTo?: MailjetAddress;
  Subject: string;
  TextPart?: string;
  HTMLPart?: string;
  InlinedAttachments?: MailjetInlineAttachment[];
  TemplateID?: number;
  TemplateLanguage?: boolean;
  Variables?: NotificationTemplateData;
}

interface MailjetSendPayload {
  Messages: MailjetMessage[];
}

interface MailjetRecipientResult {
  Email?: string;
  MessageUUID?: string;
  MessageID?: number | string;
}

interface MailjetMessageError {
  ErrorIdentifier?: string;
  ErrorCode?: string;
  StatusCode?: number;
  ErrorMessage?: string;
}

interface MailjetMessageResult {
  Status?: string;
  To?: MailjetRecipientResult[];
  Errors?: MailjetMessageError[];
}

interface MailjetSendResponse {
  Messages?: MailjetMessageResult[];
  ErrorMessage?: string;
  ErrorCode?: string;
  StatusCode?: number;
}

@Injectable()
export class MailjetEmailProvider implements EmailProvider {
  private readonly logger = new Logger(MailjetEmailProvider.name);

  constructor(
    @Inject(NOTIFICATION_CONFIG) private readonly config: NotificationConfig,
  ) {}

  async sendEmail(request: EmailSendRequest): Promise<NotificationDeliveryResult> {
    const apiKey = this.config.mailjetApiKey?.trim();
    const secretKey = this.config.mailjetSecretKey?.trim();
    if (!apiKey || !secretKey) {
      throw new BadGatewayException('Mailjet credentials are not configured');
    }

    const payload: MailjetSendPayload = {
      Messages: [this.buildMessage(request)],
    };

    const timeoutMs = this.config.mailjetTimeoutMs ?? DEFAULT_MAILJET_TIMEOUT_MS;
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);
    const authToken = Buffer.from(`${apiKey}:${secretKey}`, 'utf8').toString('base64');

    let response: Response;
    try {
      response = await fetch(MAILJET_SEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (error) {
      if (this.isAbortError(error)) {
        this.logger.error(`Mailjet sendEmail timed out after ${timeoutMs}ms`);
        throw new GatewayTimeoutException(`Mailjet request timed out after ${timeoutMs}ms`);
      }
      const message = error instanceof Error ? error.message : 'Network error calling Mailjet';
      this.logger.error(`Mailjet sendEmail network failure: ${message}`);
      throw new BadGatewayException(`Failed to send email via Mailjet: ${message}`);
    } finally {
      clearTimeout(timeoutHandle);
    }

    const parsedBody = await this.parseJsonSafely(response);

    if (!response.ok) {
      this.handleHttpError(response.status, parsedBody);
    }

    const messageResult = parsedBody?.Messages?.[0];
    if (!messageResult || messageResult.Status !== 'success') {
      const errorDetail = this.formatMessageErrors(messageResult?.Errors);
      this.logger.error(`Mailjet message-level delivery failure: ${errorDetail}`);
      throw new BadGatewayException(`Mailjet delivery failed: ${errorDetail}`);
    }

    const firstTo = messageResult.To?.[0];
    const providerMessageId =
      firstTo?.MessageUUID?.trim() ||
      (firstTo?.MessageID !== undefined && firstTo?.MessageID !== null
        ? String(firstTo.MessageID)
        : undefined);

    return {
      providerMessageId,
      acceptedAt: this.resolveAcceptedAt(response),
    };
  }

  private buildMessage(request: EmailSendRequest): MailjetMessage {
    const message: MailjetMessage = {
      From: this.resolveFromAddress(request.from),
      To: [{ Email: request.to.trim() }],
      Subject: request.subject,
    };

    if (request.cc?.length) {
      message.Cc = request.cc.map((email) => ({ Email: email.trim() }));
    }

    if (request.bcc?.length) {
      message.Bcc = request.bcc.map((email) => ({ Email: email.trim() }));
    }

    const replyToAddresses = request.replyTo?.length
      ? request.replyTo
      : this.config.replyToEmail
        ? [this.config.replyToEmail]
        : [];
    if (replyToAddresses.length > 1) {
      // Mailjet Send API v3.1 only accepts a single ReplyTo object per message.
      this.logger.warn(
        `Mailjet supports only a single Reply-To address; using the first of ${replyToAddresses.length} addresses`,
      );
    }
    if (replyToAddresses.length > 0) {
      message.ReplyTo = { Email: replyToAddresses[0].trim() };
    }

    if (request.templateId !== undefined) {
      message.TemplateID = request.templateId;
      message.TemplateLanguage = true;
      if (request.templateVariables) {
        message.Variables = request.templateVariables;
      }
      return message;
    }

    if (request.textBody !== undefined) {
      message.TextPart = request.textBody;
    }
    if (request.htmlBody !== undefined) {
      message.HTMLPart = request.htmlBody;
    }
    if (message.TextPart === undefined && message.HTMLPart === undefined) {
      message.TextPart = '';
    }

    if (request.inlineAttachments?.length) {
      message.InlinedAttachments = request.inlineAttachments.map((attachment) => ({
        ContentType: attachment.contentType,
        Filename: attachment.filename,
        ContentID: attachment.cid,
        Base64Content: attachment.content.toString('base64'),
      }));
    }

    return message;
  }

  private resolveFromAddress(overrideFrom?: string): MailjetAddress {
    const trimmed = overrideFrom?.trim();
    if (trimmed) {
      const match = trimmed.match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/);
      if (match) {
        const name = match[1]?.trim();
        const email = match[2].trim();
        return name ? { Email: email, Name: name } : { Email: email };
      }
      return { Email: trimmed };
    }

    const sanitizedName = this.config.fromName.replace(/["<>]/g, '').trim();
    return sanitizedName
      ? { Email: this.config.fromEmail, Name: sanitizedName }
      : { Email: this.config.fromEmail };
  }

  private handleHttpError(status: number, body: MailjetSendResponse | null): never {
    if (status === 401 || status === 403) {
      this.logger.error(`Mailjet authentication failed (HTTP ${status})`);
      throw new BadGatewayException(`Mailjet authentication failed (HTTP ${status})`);
    }

    if (status === 429) {
      this.logger.warn('Mailjet rate limit exceeded (HTTP 429)');
      throw new HttpException(
        'Mailjet rate limit exceeded (HTTP 429)',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const detail =
      body?.ErrorMessage ||
      this.formatMessageErrors(body?.Messages?.[0]?.Errors) ||
      `HTTP ${status}`;
    this.logger.error(`Mailjet HTTP failure (${status}): ${detail}`);
    throw new BadGatewayException(`Mailjet delivery failed (HTTP ${status}): ${detail}`);
  }

  private formatMessageErrors(errors?: MailjetMessageError[]): string {
    if (!errors?.length) {
      return 'Unknown Mailjet message error';
    }
    return errors
      .map((err) => {
        const code = err.ErrorCode ? `[${err.ErrorCode}] ` : '';
        return `${code}${err.ErrorMessage || 'Unknown error'}`;
      })
      .join('; ');
  }

  private async parseJsonSafely(response: Response): Promise<MailjetSendResponse | null> {
    try {
      const text = await response.text();
      if (!text.trim()) {
        return null;
      }
      return JSON.parse(text) as MailjetSendResponse;
    } catch {
      return null;
    }
  }

  private resolveAcceptedAt(response: Response): Date {
    const headerDate = response.headers?.get('date');
    if (headerDate) {
      const parsed = new Date(headerDate);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }
    return new Date();
  }

  private isAbortError(error: unknown): boolean {
    if (!(error instanceof Error)) {
      return false;
    }
    return error.name === 'AbortError' || error.name === 'TimeoutError';
  }
}
