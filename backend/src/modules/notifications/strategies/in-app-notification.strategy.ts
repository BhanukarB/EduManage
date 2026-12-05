import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { NotificationChannel } from '../enums/notification.enum';
import {
  FCM_PROVIDER,
  FcmProvider,
  InAppChannelPayload,
  NotificationDeliveryResult,
  NotificationSendInput,
  NotificationStrategy,
  NotificationTemplateContent,
  NotificationTemplateData,
  RateLimitConfig,
  RenderedNotificationContent,
} from '../interfaces/notification.interface';
import { renderNotificationTemplateContent } from '../templates/template-interpolation';

const DEFAULT_RATE_LIMIT_MAX = 120;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const IN_APP_FALLBACK_ADDRESS = 'in-app';

@Injectable()
export class InAppNotificationStrategy implements NotificationStrategy {
  readonly channel = NotificationChannel.IN_APP;

  constructor(@Inject(FCM_PROVIDER) private readonly fcmProvider: FcmProvider) {}

  getRateLimitConfig(): RateLimitConfig {
    const maxRequests = Number(process.env.IN_APP_RATE_LIMIT_MAX) || DEFAULT_RATE_LIMIT_MAX;
    const windowMs = Number(process.env.IN_APP_RATE_LIMIT_WINDOW_MS) || DEFAULT_RATE_LIMIT_WINDOW_MS;
    return { maxRequests, windowMs };
  }

  validate(input: NotificationSendInput): void {
    const address = input.recipientAddress?.trim();
    if (!address) {
      throw new BadRequestException('In-app notification requires a recipient address or user key');
    }
    if (!input.title?.trim()) {
      throw new BadRequestException('In-app notification requires a non-empty title');
    }
    if (!input.message?.trim()) {
      throw new BadRequestException('In-app notification requires a non-empty message');
    }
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
    const explicitTokens = payload.tokens ?? [];
    const tokens =
      explicitTokens.length > 0
        ? explicitTokens
        : this.isLikelyFcmToken(input.recipientAddress)
          ? [input.recipientAddress.trim()]
          : [];

    if (tokens.length === 0) {
      return {
        providerMessageId: 'in-app-db-only',
        acceptedAt: new Date(),
      };
    }

    const data: Record<string, string> = {
      ...(payload.data ?? {}),
      ...(payload.eventCode ? { eventCode: payload.eventCode } : {}),
    };

    const result = await this.fcmProvider.sendToTokens({
      tokens,
      title: input.title.trim(),
      body: input.message.trim(),
      data: Object.keys(data).length > 0 ? data : undefined,
      imageUrl: payload.imageUrl,
    });

    return {
      providerMessageId:
        result.messageIds[0] ??
        (result.successCount > 0 ? `fcm-sent-${result.successCount}` : 'in-app-db-only'),
      acceptedAt: result.acceptedAt,
      invalidTokens: result.invalidTokens.length > 0 ? result.invalidTokens : undefined,
    };
  }

  private extractPayload(raw?: Record<string, unknown>): InAppChannelPayload {
    if (!raw) {
      return {};
    }
    const tokens = Array.isArray(raw.tokens)
      ? raw.tokens.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : undefined;

    let data: Record<string, string> | undefined;
    if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
      data = {};
      for (const [key, value] of Object.entries(raw.data)) {
        if (value !== undefined && value !== null) {
          data[key] = String(value);
        }
      }
    }

    return {
      tokens,
      data,
      eventCode: typeof raw.eventCode === 'string' ? raw.eventCode : undefined,
      imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : undefined,
    };
  }

  private isLikelyFcmToken(address: string): boolean {
    const trimmed = address.trim();
    if (!trimmed || trimmed === IN_APP_FALLBACK_ADDRESS || trimmed.startsWith('user:')) {
      return false;
    }
    return trimmed.length > 20;
  }
}
