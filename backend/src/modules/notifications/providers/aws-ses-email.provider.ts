import {
  BadGatewayException,
  Inject,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { randomUUID } from 'crypto';
import { Logger } from '../../../logger';
import {
  EmailProvider,
  EmailSendRequest,
  NotificationDeliveryResult,
  SES_CLIENT,
} from '../interfaces/notification.interface';
import { NOTIFICATION_CONFIG, type NotificationConfig } from '../notifications.config';

@Injectable()
export class AwsSesEmailProvider implements EmailProvider, OnModuleDestroy {
  private readonly logger = new Logger(AwsSesEmailProvider.name);

  constructor(
    @Inject(SES_CLIENT) private readonly sesClient: SESv2Client,
    @Inject(NOTIFICATION_CONFIG) private readonly config: NotificationConfig,
  ) {}

  onModuleDestroy(): void {
    this.sesClient.destroy();
  }

  async sendEmail(request: EmailSendRequest): Promise<NotificationDeliveryResult> {
    const fromEmailAddress = request.from?.trim() || this.formatFromAddress();
    const replyToAddresses = request.replyTo?.length
      ? request.replyTo
      : this.config.replyToEmail
        ? [this.config.replyToEmail]
        : undefined;

    const command = request.inlineAttachments?.length
      ? new SendEmailCommand({
          FromEmailAddress: fromEmailAddress,
          Destination: {
            ToAddresses: [request.to],
            CcAddresses: request.cc?.length ? request.cc : undefined,
            BccAddresses: request.bcc?.length ? request.bcc : undefined,
          },
          ConfigurationSetName: this.config.configurationSetName,
          Content: {
            Raw: {
              Data: this.buildRawMimeMessage(fromEmailAddress, request, replyToAddresses),
            },
          },
        })
      : this.buildSimpleCommand(fromEmailAddress, request, replyToAddresses);

    try {
      const response = await this.sesClient.send(command);
      return {
        providerMessageId: response.MessageId,
        acceptedAt: new Date(),
      };
    } catch (error) {
      this.logger.error(`AWS SES sendEmail failed for ${request.to}`, error);
      const message = error instanceof Error ? error.message : 'Failed to send email via AWS SES';
      throw new BadGatewayException(message);
    }
  }

  private buildSimpleCommand(
    fromEmailAddress: string,
    request: EmailSendRequest,
    replyToAddresses: string[] | undefined,
  ): SendEmailCommand {
    const body: { Text?: { Data: string; Charset: string }; Html?: { Data: string; Charset: string } } = {};
    if (request.textBody) {
      body.Text = { Data: request.textBody, Charset: 'UTF-8' };
    }
    if (request.htmlBody) {
      body.Html = { Data: request.htmlBody, Charset: 'UTF-8' };
    }
    if (!body.Text && !body.Html) {
      body.Text = { Data: '', Charset: 'UTF-8' };
    }

    return new SendEmailCommand({
      FromEmailAddress: fromEmailAddress,
      Destination: {
        ToAddresses: [request.to],
        CcAddresses: request.cc?.length ? request.cc : undefined,
        BccAddresses: request.bcc?.length ? request.bcc : undefined,
      },
      ReplyToAddresses: replyToAddresses,
      ConfigurationSetName: this.config.configurationSetName,
      Content: {
        Simple: {
          Subject: { Data: request.subject, Charset: 'UTF-8' },
          Body: body,
        },
      },
    });
  }

  private buildRawMimeMessage(
    fromEmailAddress: string,
    request: EmailSendRequest,
    replyToAddresses: string[] | undefined,
  ): Uint8Array {
    const relatedBoundary = `----=_Related_${randomUUID()}`;
    const altBoundary = `----=_Alt_${randomUUID()}`;
    const lines: string[] = [
      `From: ${fromEmailAddress}`,
      `To: ${request.to}`,
    ];

    if (request.cc?.length) {
      lines.push(`Cc: ${request.cc.join(', ')}`);
    }
    if (replyToAddresses?.length) {
      lines.push(`Reply-To: ${replyToAddresses.join(', ')}`);
    }

    lines.push(
      `Subject: =?UTF-8?B?${Buffer.from(request.subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/related; boundary="${relatedBoundary}"`,
      '',
      `--${relatedBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
    );

    if (request.textBody) {
      lines.push(
        `--${altBoundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        this.wrapBase64(Buffer.from(request.textBody, 'utf8')),
        '',
      );
    }

    if (request.htmlBody) {
      lines.push(
        `--${altBoundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        this.wrapBase64(Buffer.from(request.htmlBody, 'utf8')),
        '',
      );
    }

    lines.push(`--${altBoundary}--`, '');

    for (const attachment of request.inlineAttachments ?? []) {
      lines.push(
        `--${relatedBoundary}`,
        `Content-Type: ${attachment.contentType}; name="${attachment.filename}"`,
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${attachment.cid}>`,
        `Content-Disposition: inline; filename="${attachment.filename}"`,
        '',
        this.wrapBase64(attachment.content),
        '',
      );
    }

    lines.push(`--${relatedBoundary}--`, '');
    return Buffer.from(lines.join('\r\n'), 'utf8');
  }

  private wrapBase64(buffer: Buffer): string {
    const b64 = buffer.toString('base64');
    return b64.match(/.{1,76}/g)?.join('\r\n') ?? b64;
  }

  private formatFromAddress(): string {
    const sanitizedName = this.config.fromName.replace(/["<>]/g, '').trim();
    return sanitizedName ? `"${sanitizedName}" <${this.config.fromEmail}>` : this.config.fromEmail;
  }
}
