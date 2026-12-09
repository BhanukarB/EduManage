import { NotificationChannel } from '../enums/notification.enum';

export const NOTIFICATION_STRATEGIES = Symbol('NOTIFICATION_STRATEGIES');
export const EMAIL_PROVIDER = Symbol('EMAIL_PROVIDER');
export const SES_CLIENT = Symbol('SES_CLIENT');
export const FCM_PROVIDER = Symbol('FCM_PROVIDER');

export type NotificationTemplateData = Record<string, string | number | boolean>;

export interface InlineEmailAttachment {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface EmailChannelPayload {
  subject?: string;
  htmlBody?: string;
  textBody?: string;
  replyTo?: string[];
  cc?: string[];
  bcc?: string[];
  inlineAttachments?: InlineEmailAttachment[];
  templateId?: number;
  templateVariables?: NotificationTemplateData;
}

export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export interface NotificationTemplateContent {
  titleTemplate: string;
  messageTemplate: string;
}

export interface RenderedNotificationContent {
  title: string;
  message: string;
}

export interface NotificationSendInput {
  recipientAddress: string;
  title: string;
  message: string;
  payload?: Record<string, unknown>;
}

export interface NotificationDeliveryResult {
  providerMessageId?: string;
  acceptedAt: Date;
  invalidTokens?: string[];
}

/**
 * Channel-level strategy contract. Each supported channel (EMAIL, SMS, etc.)
 * implements this interface and delegates external delivery to a provider adapter.
 */
export interface NotificationStrategy {
  readonly channel: NotificationChannel;
  getRateLimitConfig(): RateLimitConfig;
  validate(input: NotificationSendInput): void;
  renderTemplate(
    template: NotificationTemplateContent,
    data?: NotificationTemplateData,
  ): RenderedNotificationContent;
  send(input: NotificationSendInput): Promise<NotificationDeliveryResult>;
}

export interface EmailSendRequest {
  to: string;
  from?: string;
  subject: string;
  textBody?: string;
  htmlBody?: string;
  replyTo?: string[];
  cc?: string[];
  bcc?: string[];
  inlineAttachments?: InlineEmailAttachment[];
  templateId?: number;
  templateVariables?: NotificationTemplateData;
}

/**
 * Provider-level adapter contract for email delivery (e.g. AWS SES, SendGrid).
 */
export interface EmailProvider {
  sendEmail(request: EmailSendRequest): Promise<NotificationDeliveryResult>;
}

export interface NotificationRecipientInput {
  recipientUserId: string;
  channels: NotificationChannel[];
  recipientAddresses: Partial<Record<NotificationChannel, string>>;
  channelPayloads?: Partial<Record<NotificationChannel, Record<string, unknown>>>;
}

export interface SendNotificationInput {
  orgId: string;
  notificationType?: number;
  templateCode?: string;
  templateData?: NotificationTemplateData;
  title?: string;
  message?: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  recipients: NotificationRecipientInput[];
}

export interface InAppChannelPayload {
  tokens?: string[];
  data?: Record<string, string>;
  eventCode?: string;
  imageUrl?: string;
}

export interface FcmSendRequest {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
  imageUrl?: string;
}

export interface FcmSendResult {
  successCount: number;
  failureCount: number;
  messageIds: string[];
  invalidTokens: string[];
  acceptedAt: Date;
}

/**
 * Provider-level adapter contract for Firebase Cloud Messaging (FCM) delivery.
 */
export interface FcmProvider {
  sendToTokens(request: FcmSendRequest): Promise<FcmSendResult>;
}

export type InAppNotificationAudience =
  | {
      type: 'CLASS_SUBJECT';
      branchId: string;
      classId: string;
      subjectId?: string | null;
    }
  | {
      type: 'SECTION';
      sectionId: string;
    }
  | {
      type: 'BATCH';
      batchId: string;
    }
  | {
      type: 'CLASS';
      branchId: string;
      classId: string;
    };

export interface TriggerInAppEventInput {
  orgId: string;
  eventCode: string;
  notificationType?: number;
  templateCode?: string;
  templateData?: NotificationTemplateData;
  title?: string;
  message?: string;
  data?: Record<string, string>;
  metadata?: Record<string, unknown>;
  recipientUserIds?: string[];
  audience?: InAppNotificationAudience;
  excludeUserIds?: string[];
  idempotencyKey?: string;
}

export interface UserFcmTokenRow {
  id: string;
  user_id: string;
  token: string;
  device_type: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface NotificationRow {
  id: string;
  org_id: string;
  recipient_user_id: string;
  title: string | null;
  message: string;
  metadata: Record<string, unknown> | null;
  notification_type: number;
  is_read: boolean;
  read_at: Date | null;
  created_at: Date;
}

export interface NotificationTemplateRow {
  id: string;
  org_id: string | null;
  template_code: string;
  title_template: string;
  message_template: string;
  channel: number;
  status: number;
  created_at: Date;
  updated_at: Date;
}

export interface NotificationDeliveryRow {
  id: string;
  notification_id: string;
  channel: number;
  recipient_address: string;
  status: number;
  provider_message_id: string | null;
  retry_count: number;
  sent_at: Date | null;
  created_at: Date;
}

export interface NotificationActor {
  id: string;
  orgId?: string | null;
  roleId?: string;
}
