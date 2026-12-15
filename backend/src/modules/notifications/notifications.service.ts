import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'crypto';
import * as bcrypt from 'bcrypt';
import { Logger } from '../../logger';
import {
  CreateNotificationTemplateDto,
  NotificationDeliveryResponseDto,
  NotificationDispatchResultDto,
  SendNotificationDto,
  UpdateNotificationTemplateDto,
} from './dtos/notification.dto';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationRecordType,
  VerificationType,
} from './enums/notification.enum';
import {
  NotificationActor,
  NotificationDeliveryRow,
  NotificationRecipientInput,
  NotificationRow,
  NotificationSendInput,
  NotificationStrategy,
  NotificationTemplateData,
  NotificationTemplateRow,
  RateLimitConfig,
  SendNotificationInput,
  TriggerInAppEventInput,
  UserFcmTokenRow,
} from './interfaces/notification.interface';
import { NotificationFactory } from './notification.factory';
import { NOTIFICATION_CONFIG, type NotificationConfig } from './notifications.config';
import { NotificationsRepository } from './notifications.repository';
import { EmailTemplateRenderer } from './templates/email-template.renderer';

const DEFAULT_MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 250;
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const PASSWORD_UPDATE_TOKEN_TTL_MS = 30 * 60 * 1000;
const CACHE_PRUNE_INTERVAL_MS = 60 * 1000;
const CACHE_PRUNE_SIZE_THRESHOLD = 512;

interface RateLimitEntry {
  timestamps: number[];
  expiresAt: number;
}

interface PreparedChannelDelivery {
  channel: NotificationChannel;
  recipientAddress: string;
  strategy: NotificationStrategy;
  sendInput: NotificationSendInput;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly rateLimitWindows = new Map<string, RateLimitEntry>();
  private readonly idempotencyCache = new Map<
    string,
    { expiresAt: number; results: NotificationDispatchResultDto[] }
  >();
  private readonly usedPasswordUpdateTokens = new Map<string, number>();
  private lastRateLimitPruneAt = 0;
  private lastIdempotencyPruneAt = 0;
  private rateLimitPruneThreshold = CACHE_PRUNE_SIZE_THRESHOLD;
  private idempotencyPruneThreshold = CACHE_PRUNE_SIZE_THRESHOLD;

  constructor(
    private readonly notificationFactory: NotificationFactory,
    private readonly notificationsRepository: NotificationsRepository,
    @Optional() private readonly emailTemplateRenderer?: EmailTemplateRenderer,
    @Optional() @Inject(NOTIFICATION_CONFIG) private readonly config?: NotificationConfig,
  ) {}

  async sendFromDto(
    dto: SendNotificationDto,
    actor: NotificationActor,
  ): Promise<NotificationDispatchResultDto[]> {
    const orgId = dto.orgId ?? actor.orgId;
    if (!orgId) {
      throw new BadRequestException('orgId is required to send notifications');
    }

    const recipients: NotificationRecipientInput[] = dto.recipients.map((recipient) => ({
      recipientUserId: recipient.recipientUserId,
      channels: recipient.channels,
      recipientAddresses: this.normalizeChannelMap(recipient.recipientAddresses),
      channelPayloads: recipient.channelPayloads
        ? this.normalizeChannelMap(recipient.channelPayloads)
        : undefined,
    }));

    return this.sendNotification({
      orgId,
      notificationType: dto.notificationType ?? NotificationRecordType.GENERAL,
      templateCode: dto.templateCode,
      templateData: dto.templateData,
      title: dto.title,
      message: dto.message,
      metadata: dto.metadata,
      idempotencyKey: dto.idempotencyKey,
      recipients,
    });
  }

  async triggerInAppEvent(
    input: TriggerInAppEventInput,
  ): Promise<NotificationDispatchResultDto[]> {
    const recipientSet = new Set<string>(
      (input.recipientUserIds ?? []).map((id) => id.trim()).filter(Boolean),
    );

    if (input.audience) {
      const audienceUsers = await this.notificationsRepository.resolveAudienceUserIds(
        input.orgId,
        input.audience,
      );
      for (const userId of audienceUsers) {
        recipientSet.add(userId);
      }
    }

    if (input.excludeUserIds?.length) {
      for (const excluded of input.excludeUserIds) {
        recipientSet.delete(excluded);
      }
    }

    const recipientUserIds = Array.from(recipientSet);
    if (recipientUserIds.length === 0) {
      return [];
    }

    const tokenMap = await this.notificationsRepository.findActiveFcmTokensByUserIds(
      recipientUserIds,
    );

    const dataPayload: Record<string, string> = {
      eventCode: input.eventCode,
      ...(input.data ?? {}),
    };

    const recipients: NotificationRecipientInput[] = recipientUserIds.map((userId) => {
      const tokens = tokenMap.get(userId) ?? [];
      return {
        recipientUserId: userId,
        channels: [NotificationChannel.IN_APP],
        recipientAddresses: {
          [NotificationChannel.IN_APP]: tokens[0] ?? 'in-app',
        },
        channelPayloads: {
          [NotificationChannel.IN_APP]: {
            tokens,
            data: dataPayload,
            eventCode: input.eventCode,
          },
        },
      };
    });

    return this.sendNotification({
      orgId: input.orgId,
      notificationType: input.notificationType ?? NotificationRecordType.GENERAL,
      templateCode: input.templateCode,
      templateData: input.templateData,
      title: input.title,
      message: input.message,
      metadata: {
        eventCode: input.eventCode,
        ...(input.metadata ?? {}),
        ...(input.data ?? {}),
      },
      idempotencyKey: input.idempotencyKey,
      recipients,
    });
  }

  async sendNotification(
    input: SendNotificationInput,
  ): Promise<NotificationDispatchResultDto[]> {
    if (!input.recipients.length) {
      throw new BadRequestException('At least one recipient is required');
    }

    const idempotencyKey = input.idempotencyKey?.trim();
    if (idempotencyKey) {
      const cached = this.getCachedIdempotentResult(idempotencyKey);
      if (cached) {
        return cached.map((item) => ({ ...item, deduplicated: true }));
      }
    }

    const results: NotificationDispatchResultDto[] = [];
    const templateCache = new Map<NotificationChannel, NotificationTemplateRow>();

    for (const recipient of input.recipients) {
      const prepared = await this.prepareRecipientDeliveries(input, recipient, templateCache);
      const primaryTitle = prepared[0]?.sendInput.title ?? input.title ?? null;
      const primaryMessage = prepared[0]?.sendInput.message ?? input.message ?? '';

      const created = await this.notificationsRepository.createNotificationWithDeliveries({
        orgId: input.orgId,
        recipientUserId: recipient.recipientUserId,
        title: primaryTitle,
        message: primaryMessage,
        metadata: input.metadata ?? null,
        notificationType: input.notificationType ?? NotificationRecordType.GENERAL,
        deliveries: prepared.map((item) => ({
          channel: item.channel,
          recipientAddress: item.recipientAddress,
        })),
      });

      const finalizedDeliveries: NotificationDeliveryResponseDto[] = [];
      for (let i = 0; i < prepared.length; i++) {
        const deliveryRow = created.deliveries[i];
        const item = prepared[i];
        const finalized = await this.dispatchWithRetries(deliveryRow, item.strategy, item.sendInput);
        finalizedDeliveries.push(this.toDeliveryResponse(finalized));
      }

      results.push({
        notificationId: created.notification.id,
        recipientUserId: recipient.recipientUserId,
        deduplicated: false,
        deliveries: finalizedDeliveries,
      });
    }

    if (idempotencyKey) {
      this.storeIdempotentResult(idempotencyKey, results);
    }

    return results;
  }

  async unreadCount(userId: string, orgId?: string | null): Promise<{ count: number }> {
    return { count: await this.notificationsRepository.unreadCount(userId, orgId) };
  }

  async getUserNotifications(
    userId: string,
    orgId?: string | null,
    unreadOnly = false,
    limit?: number,
    offset?: number,
  ): Promise<NotificationRow[]> {
    return this.notificationsRepository.findUserNotifications(userId, orgId, unreadOnly, limit, offset);
  }

  async markAsRead(notificationId: string, userId: string, orgId?: string | null): Promise<NotificationRow> {
    const updated = await this.notificationsRepository.markNotificationRead(notificationId, userId, orgId);
    if (!updated) {
      throw new NotFoundException('Notification not found');
    }
    return updated;
  }

  async markAllAsRead(userId: string, orgId?: string | null): Promise<{ updated: number }> {
    const updated = await this.notificationsRepository.markAllNotificationsRead(userId, orgId);
    return { updated };
  }

  async removeFcmToken(userId: string, token: string): Promise<void> {
    await this.notificationsRepository.removeFcmToken(userId, token);
  }

  async registerFcmToken(
    userId: string,
    fcmToken: string,
    deviceType?: string | null,
  ): Promise<UserFcmTokenRow> {
    return this.notificationsRepository.upsertFcmToken(userId, fcmToken, deviceType);
  }

  async createTemplate(
    dto: CreateNotificationTemplateDto,
    actor: NotificationActor,
  ): Promise<NotificationTemplateRow> {
    // Ensure channel is supported before saving template
    this.notificationFactory.getStrategy(dto.channel);
    return this.notificationsRepository.createTemplate({
      orgId: dto.orgId ?? actor.orgId ?? null,
      templateCode: dto.templateCode.trim(),
      titleTemplate: dto.titleTemplate,
      messageTemplate: dto.messageTemplate,
      channel: dto.channel,
    });
  }

  async getAllTemplates(orgId?: string | null): Promise<NotificationTemplateRow[]> {
    return this.notificationsRepository.findAllTemplates(orgId);
  }

  async getTemplateById(id: string): Promise<NotificationTemplateRow> {
    const template = await this.notificationsRepository.findTemplateById(id);
    if (!template) {
      throw new NotFoundException('Notification template not found');
    }
    return template;
  }

  async updateTemplate(
    id: string,
    dto: UpdateNotificationTemplateDto,
  ): Promise<NotificationTemplateRow> {
    const updated = await this.notificationsRepository.updateTemplate(id, {
      titleTemplate: dto.titleTemplate,
      messageTemplate: dto.messageTemplate,
      status: dto.status,
    });
    if (!updated) {
      throw new NotFoundException('Notification template not found');
    }
    return updated;
  }

  async deleteTemplate(id: string): Promise<{ deleted: true }> {
    const deleted = await this.notificationsRepository.softDeleteTemplate(id);
    if (!deleted) {
      throw new NotFoundException('Notification template not found');
    }
    return { deleted: true };
  }

  async sendUserVerificationEmail(input: {
    userId: string;
    orgId?: string | null;
    name?: string;
    emailId?: string;
    enrollmentId?: string | null;
    role?: string;
    organisation?: string;
  }): Promise<NotificationDispatchResultDto[]> {
    const context = await this.notificationsRepository.findUserVerificationContext(
      input.userId,
      input.orgId,
    );

    const emailId = input.emailId?.trim() || context?.emailId?.trim();
    const orgId = input.orgId ?? context?.orgId;
    if (!emailId || !orgId) {
      throw new BadRequestException('User email and organisation are required to send verification email');
    }

    const name = input.name?.trim() || context?.fullName || 'User';
    const enrollmentId = input.enrollmentId ?? context?.enrollmentId ?? 'N/A';
    const role = this.formatRoleLabel(input.role || context?.roleName || 'Member');
    const organisation = input.organisation?.trim() || context?.organisationName || 'EdBook';

    const ttlDays = this.config?.verificationLinkTtlDays ?? 7;
    const verificationId = randomUUID();
    const rawSecret = randomBytes(24).toString('base64url');
    const encryptedCode = this.encryptVerificationCode(rawSecret);
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.notificationsRepository.createVerificationCode({
      id: verificationId,
      userId: input.userId,
      channel: NotificationChannel.EMAIL,
      verificationType: VerificationType.EMAIL_VERIFICATION,
      encryptedCode,
      expiresAt,
    });

    const urlToken = this.encryptUrlSafe(`${verificationId}.${rawSecret}`);
    const frontendUrl =
      this.config?.frontendUrl ||
      (process.env.FRONTEND_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
    const verificationUrl = `${frontendUrl}/verify-email?token=${urlToken}`;

    const expiresInDays = ttlDays;
    const year = new Date().getFullYear();
    const templateVariables: NotificationTemplateData = {
      name,
      enrollmentId,
      role,
      organisation,
      verificationUrl,
      expiresInDays,
      year,
    };

    const textBody = [
      `Dear ${name},`,
      '',
      `Welcome to EdBook. You have been onboarded with ${organisation}.`,
      `Please verify your email address and activate your account by visiting: ${verificationUrl}`,
      `This link is valid for ${ttlDays} days.`,
      '',
      `Name: ${name}`,
      `Enrollment ID: ${enrollmentId}`,
      `Role: ${role}`,
      `Organisation: ${organisation}`,
    ].join('\n');

    const isMailjet = this.config?.emailProvider === 'mailjet';
    let emailPayload: Record<string, unknown>;

    if (isMailjet) {
      emailPayload = {
        subject: 'Verify your EdBook email address',
        templateId: this.config?.mailjetVerificationTemplateId ?? 8605712,
        templateVariables,
      };
    } else {
      const renderer = this.emailTemplateRenderer ?? new EmailTemplateRenderer();
      const logoBytes = renderer.loadAsset('edbook-logo.png');
      const logoUrl = logoBytes
        ? 'cid:edbook-logo'
        : this.config?.logoUrl || `${frontendUrl}/edbook-logo.png`;
      const htmlBody = renderer.render('user-verification', {
        logoUrl,
        ...templateVariables,
      });

      emailPayload = {
        subject: 'Verify your EdBook email address',
        htmlBody,
        textBody,
        ...(logoBytes
          ? {
              inlineAttachments: [
                {
                  cid: 'edbook-logo',
                  filename: 'edbook-logo.png',
                  contentType: 'image/png',
                  content: logoBytes,
                },
              ],
            }
          : {}),
      };
    }

    return this.sendNotification({
      orgId,
      notificationType: NotificationRecordType.SYSTEM,
      title: 'Verify your EdBook email address',
      message: textBody,
      recipients: [
        {
          recipientUserId: input.userId,
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: emailId },
          channelPayloads: {
            [NotificationChannel.EMAIL]: emailPayload,
          },
        },
      ],
    });
  }

  async verifyEmailToken(token: string): Promise<{
    verified: boolean;
    status: 'verified' | 'already_verified';
    message: string;
    requiresPasswordUpdate?: boolean;
    passwordUpdateToken?: string;
  }> {
    const { record } = await this.verifyEncryptedTokenRecord(
      token,
      VerificationType.EMAIL_VERIFICATION,
      'Invalid verification link',
    );

    if (record.verified_at !== null) {
      return {
        verified: true,
        status: 'already_verified',
        message: 'Your email address is already verified.',
        requiresPasswordUpdate: false,
      };
    }

    if (new Date(record.expires_at).getTime() <= Date.now()) {
      throw new BadRequestException('Verification link has expired');
    }

    await this.notificationsRepository.markVerificationCodeAndEmailVerified(
      record.id,
      record.user_id,
    );

    const passwordUpdateToken = this.encryptUrlSafe(
      JSON.stringify({
        userId: record.user_id,
        verificationId: record.id,
        exp: Date.now() + PASSWORD_UPDATE_TOKEN_TTL_MS,
      }),
    );

    return {
      verified: true,
      status: 'verified',
      message: 'Your email address has been verified. Please set your new password.',
      requiresPasswordUpdate: true,
      passwordUpdateToken,
    };
  }

  async completeVerificationPasswordUpdate(
    token: string,
    newPassword: string,
  ): Promise<{ updated: boolean; message: string }> {
    if (!token?.trim()) {
      throw new BadRequestException('Password update token is required');
    }
    if (!newPassword || newPassword.length < 8 || newPassword.length > 72) {
      throw new BadRequestException('Password must be between 8 and 72 characters');
    }

    let payload: { userId?: string; verificationId?: string; exp?: number };
    try {
      const decrypted = this.decryptUrlSafe(token.trim());
      payload = JSON.parse(decrypted) as {
        userId?: string;
        verificationId?: string;
        exp?: number;
      };
    } catch {
      throw new BadRequestException('Invalid or expired password update token');
    }

    if (
      !payload.userId ||
      !payload.verificationId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      throw new BadRequestException('Invalid or expired password update token');
    }

    const now = Date.now();
    for (const [key, exp] of this.usedPasswordUpdateTokens.entries()) {
      if (exp <= now) {
        this.usedPasswordUpdateTokens.delete(key);
      }
    }
    if (this.usedPasswordUpdateTokens.has(payload.verificationId)) {
      throw new BadRequestException('This password update link has already been used');
    }

    const record = await this.notificationsRepository.findVerificationCodeById(
      payload.verificationId,
    );
    if (
      !record ||
      record.user_id !== payload.userId ||
      record.verification_type !== VerificationType.EMAIL_VERIFICATION ||
      record.verified_at === null
    ) {
      throw new BadRequestException('Invalid password update token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updated = await this.notificationsRepository.updateUserPasswordHash(
      payload.userId,
      passwordHash,
    );
    if (!updated) {
      throw new NotFoundException('User account not found');
    }

    this.usedPasswordUpdateTokens.set(payload.verificationId, payload.exp);
    return {
      updated: true,
      message: 'Your password has been updated. You can now sign in.',
    };
  }

  async requestPasswordReset(email: string): Promise<{ sent: boolean; message: string }> {
    const genericMessage =
      'If an account with that email exists, we have sent a password reset link.';
    const trimmedEmail = email?.trim();
    if (!trimmedEmail) {
      throw new BadRequestException('Email address is required');
    }

    const user = await this.notificationsRepository.findUserByEmailForPasswordReset(trimmedEmail);
    if (!user) {
      return { sent: true, message: genericMessage };
    }

    const ttlMinutes = 30;
    const verificationId = randomUUID();
    const rawSecret = randomBytes(24).toString('base64url');
    const encryptedCode = this.encryptVerificationCode(rawSecret);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    await this.notificationsRepository.createVerificationCode({
      id: verificationId,
      userId: user.userId,
      channel: NotificationChannel.EMAIL,
      verificationType: VerificationType.PASSWORD_UPDATE,
      encryptedCode,
      expiresAt,
    });

    const urlToken = this.encryptUrlSafe(`${verificationId}.${rawSecret}`);
    const frontendUrl =
      this.config?.frontendUrl ||
      (process.env.FRONTEND_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
    const resetUrl = `${frontendUrl}/reset-password?token=${urlToken}`;
    const year = new Date().getFullYear();

    const templateVariables: NotificationTemplateData = {
      name: user.fullName,
      emailId: user.emailId,
      resetUrl,
      expiresInMinutes: ttlMinutes,
      year,
    };

    const textBody = [
      `Dear ${user.fullName},`,
      '',
      `We received a request to reset the password for your EdBook account (${user.emailId}).`,
      `Reset your password by visiting: ${resetUrl}`,
      `This link is valid for ${ttlMinutes} minutes.`,
      '',
      'If you did not request a password reset, you can safely ignore this email.',
    ].join('\n');

    const isMailjet = this.config?.emailProvider === 'mailjet';
    let emailPayload: Record<string, unknown>;

    if (isMailjet) {
      emailPayload = {
        subject: 'Reset your EdBook password',
        templateId: this.config?.mailjetPasswordResetTemplateId ?? 8605764,
        templateVariables,
      };
    } else {
      const renderer = this.emailTemplateRenderer ?? new EmailTemplateRenderer();
      const htmlBody = renderer.render('password-reset', templateVariables);

      emailPayload = {
        subject: 'Reset your EdBook password',
        htmlBody,
        textBody,
      };
    }

    if (user.orgId) {
      await this.sendNotification({
        orgId: user.orgId,
        notificationType: NotificationRecordType.SYSTEM,
        title: 'Reset your EdBook password',
        message: textBody,
        recipients: [
          {
            recipientUserId: user.userId,
            channels: [NotificationChannel.EMAIL],
            recipientAddresses: { [NotificationChannel.EMAIL]: user.emailId },
            channelPayloads: {
              [NotificationChannel.EMAIL]: emailPayload,
            },
          },
        ],
      });
    } else {
      const strategy = this.notificationFactory.getStrategy(NotificationChannel.EMAIL);
      this.enforceRateLimit(NotificationChannel.EMAIL, user.emailId, strategy.getRateLimitConfig());
      await strategy.send({
        recipientAddress: user.emailId,
        title: 'Reset your EdBook password',
        message: textBody,
        payload: emailPayload,
      });
    }

    return { sent: true, message: genericMessage };
  }

  async resetPasswordWithToken(
    token: string,
    newPassword: string,
  ): Promise<{ updated: boolean; message: string }> {
    if (!newPassword || newPassword.length < 8 || newPassword.length > 72) {
      throw new BadRequestException('Password must be between 8 and 72 characters');
    }

    const { record } = await this.verifyEncryptedTokenRecord(
      token,
      VerificationType.PASSWORD_UPDATE,
      'Invalid password reset link',
    );

    if (record.verified_at !== null) {
      throw new BadRequestException('This password reset link has already been used');
    }

    if (new Date(record.expires_at).getTime() <= Date.now()) {
      throw new BadRequestException('Password reset link has expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updated = await this.notificationsRepository.resetUserPasswordWithVerification(
      record.id,
      record.user_id,
      passwordHash,
    );
    if (!updated) {
      throw new BadRequestException('This password reset link is no longer valid');
    }

    return {
      updated: true,
      message: 'Your password has been updated. You can now sign in.',
    };
  }

  private async prepareRecipientDeliveries(
    input: SendNotificationInput,
    recipient: NotificationRecipientInput,
    templateCache: Map<NotificationChannel, NotificationTemplateRow>,
  ): Promise<PreparedChannelDelivery[]> {
    if (!recipient.channels.length) {
      throw new BadRequestException(`No channels specified for recipient ${recipient.recipientUserId}`);
    }

    const uniqueChannels = Array.from(new Set(recipient.channels));
    const prepared: PreparedChannelDelivery[] = [];

    for (const channel of uniqueChannels) {
      const strategy = this.notificationFactory.getStrategy(channel);
      const recipientAddress = recipient.recipientAddresses[channel]?.trim();
      if (!recipientAddress) {
        throw new BadRequestException(
          `Missing recipient address for channel ${NotificationChannel[channel] ?? channel}`,
        );
      }

      let title = input.title ?? '';
      let message = input.message ?? '';

      if (input.templateCode) {
        let template = templateCache.get(channel);
        if (!template) {
          template = await this.notificationsRepository.findActiveTemplate(
            input.templateCode,
            channel,
            input.orgId,
          );
          if (!template) {
            throw new NotFoundException(
              `Active template "${input.templateCode}" not found for channel ${NotificationChannel[channel] ?? channel}`,
            );
          }
          templateCache.set(channel, template);
        }
        const rendered = strategy.renderTemplate(
          {
            titleTemplate: template.title_template,
            messageTemplate: template.message_template,
          },
          input.templateData,
        );
        title = rendered.title;
        message = rendered.message;
      }

      const sendInput: NotificationSendInput = {
        recipientAddress,
        title,
        message,
        payload: recipient.channelPayloads?.[channel],
      };

      strategy.validate(sendInput);
      this.enforceRateLimit(channel, recipientAddress, strategy.getRateLimitConfig());

      prepared.push({
        channel,
        recipientAddress,
        strategy,
        sendInput,
      });
    }

    return prepared;
  }

  private async dispatchWithRetries(
    delivery: NotificationDeliveryRow,
    strategy: NotificationStrategy,
    sendInput: NotificationSendInput,
  ): Promise<NotificationDeliveryRow> {
    const maxRetries = Number(process.env.NOTIFICATION_MAX_RETRIES) || DEFAULT_MAX_RETRIES;
    let attempt = 0;

    while (attempt <= maxRetries) {
      try {
        const result = await strategy.send(sendInput);
        if (result.invalidTokens?.length) {
          try {
            await this.notificationsRepository.deactivateFcmTokens(result.invalidTokens);
          } catch (tokenError) {
            this.logger.warn(
              `Failed to deactivate invalid FCM tokens for delivery ${delivery.id}: ${String(tokenError)}`,
            );
          }
        }
        const updated = await this.notificationsRepository.markDeliverySent(
          delivery.id,
          result.providerMessageId ?? null,
          attempt,
          result.acceptedAt,
        );
        return updated ?? {
          ...delivery,
          status: NotificationDeliveryStatus.SENT,
          provider_message_id: result.providerMessageId ?? null,
          retry_count: attempt,
          sent_at: result.acceptedAt,
        };
      } catch (error) {
        if (error instanceof BadRequestException) {
          await this.notificationsRepository.markDeliveryFailed(delivery.id, attempt);
          throw error;
        }

        if (attempt >= maxRetries) {
          this.logger.error(
            `Delivery ${delivery.id} failed after ${attempt + 1} attempts`,
            error,
          );
          const failed = await this.notificationsRepository.markDeliveryFailed(delivery.id, attempt);
          return failed ?? {
            ...delivery,
            status: NotificationDeliveryStatus.FAILED,
            retry_count: attempt,
          };
        }

        attempt += 1;
        await this.delay(RETRY_BASE_DELAY_MS * attempt);
      }
    }

    return delivery;
  }

  private enforceRateLimit(
    channel: NotificationChannel,
    recipientAddress: string,
    config: RateLimitConfig,
  ): void {
    const now = Date.now();
    this.rateLimitPruneThreshold = this.pruneExpired(
      this.rateLimitWindows,
      now,
      this.lastRateLimitPruneAt,
      this.rateLimitPruneThreshold,
      (entry, ts) => entry.expiresAt <= ts,
      (ts) => {
        this.lastRateLimitPruneAt = ts;
      },
    );
    const key = `${channel}:${recipientAddress.toLowerCase()}`;
    const existing = this.rateLimitWindows.get(key)?.timestamps ?? [];
    const active = existing.filter((timestamp) => now - timestamp < config.windowMs);

    if (active.length >= config.maxRequests) {
      this.rateLimitWindows.set(key, {
        timestamps: active,
        expiresAt: (active[active.length - 1] ?? now) + config.windowMs,
      });
      throw new HttpException(
        `Rate limit exceeded for ${NotificationChannel[channel] ?? channel} notifications`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    active.push(now);
    this.rateLimitWindows.set(key, {
      timestamps: active,
      expiresAt: now + config.windowMs,
    });
  }

  private getCachedIdempotentResult(
    key: string,
  ): NotificationDispatchResultDto[] | undefined {
    const now = Date.now();
    const entry = this.idempotencyCache.get(key);
    if (!entry) {
      return undefined;
    }
    if (now > entry.expiresAt) {
      this.idempotencyCache.delete(key);
      return undefined;
    }
    return entry.results;
  }

  private storeIdempotentResult(
    key: string,
    results: NotificationDispatchResultDto[],
  ): void {
    const now = Date.now();
    this.idempotencyPruneThreshold = this.pruneExpired(
      this.idempotencyCache,
      now,
      this.lastIdempotencyPruneAt,
      this.idempotencyPruneThreshold,
      (entry, ts) => ts > entry.expiresAt,
      (ts) => {
        this.lastIdempotencyPruneAt = ts;
      },
    );
    this.idempotencyCache.set(key, {
      expiresAt: now + IDEMPOTENCY_TTL_MS,
      results,
    });
  }

  private pruneExpired<T>(
    map: Map<string, T>,
    now: number,
    lastPruneAt: number,
    sizeThreshold: number,
    isExpired: (entry: T, ts: number) => boolean,
    setLastPruneAt: (ts: number) => void,
  ): number {
    if (now - lastPruneAt < CACHE_PRUNE_INTERVAL_MS && map.size < sizeThreshold) {
      return sizeThreshold;
    }
    setLastPruneAt(now);
    for (const [key, entry] of map.entries()) {
      if (isExpired(entry, now)) {
        map.delete(key);
      }
    }
    return Math.max(CACHE_PRUNE_SIZE_THRESHOLD, map.size * 2);
  }

  private normalizeChannelMap<T>(record: Record<string, T>): Partial<Record<NotificationChannel, T>> {
    const normalized: Partial<Record<NotificationChannel, T>> = {};
    for (const [key, value] of Object.entries(record)) {
      const numericKey = Number(key) as NotificationChannel;
      if (!Number.isNaN(numericKey)) {
        normalized[numericKey] = value;
      }
    }
    return normalized;
  }

  private toDeliveryResponse(row: NotificationDeliveryRow): NotificationDeliveryResponseDto {
    return {
      id: row.id,
      notificationId: row.notification_id,
      channel: row.channel as NotificationChannel,
      recipientAddress: row.recipient_address,
      status: row.status as NotificationDeliveryStatus,
      providerMessageId: row.provider_message_id,
      retryCount: row.retry_count,
      sentAt: row.sent_at,
      createdAt: row.created_at,
    };
  }

  private async delay(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  private formatRoleLabel(role: string): string {
    return role
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  private getEncryptionKey(): Buffer {
    const secret =
      this.config?.verificationCodeSecret ||
      process.env.VERIFICATION_CODE_SECRET?.trim() ||
      process.env.JWT_SECRET?.trim();
    if (!secret) {
      throw new HttpException(
        'VERIFICATION_CODE_SECRET or JWT_SECRET must be configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return createHash('sha256').update(secret).digest();
  }

  private encryptAesGcm(
    plaintext: string,
    encoding: 'hex' | 'base64url',
    separator: ':' | '.',
  ): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.getEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString(encoding)}${separator}${authTag.toString(encoding)}${separator}${encrypted.toString(encoding)}`;
  }

  private decryptAesGcm(
    payload: string,
    encoding: 'hex' | 'base64url',
    separator: ':' | '.',
    errorMessage: string,
  ): string {
    const parts = payload.split(separator);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new BadRequestException(errorMessage);
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.getEncryptionKey(),
      Buffer.from(parts[0], encoding),
    );
    decipher.setAuthTag(Buffer.from(parts[1], encoding));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parts[2], encoding)),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  private encryptVerificationCode(code: string): string {
    return this.encryptAesGcm(code, 'hex', ':');
  }

  private decryptVerificationCode(payload: string): string {
    return this.decryptAesGcm(payload, 'hex', ':', 'Corrupted verification code payload');
  }

  private encryptUrlSafe(plaintext: string): string {
    return this.encryptAesGcm(plaintext, 'base64url', '.');
  }

  private async verifyEncryptedTokenRecord(
    token: string,
    expectedType: VerificationType,
    invalidMessage: string,
  ) {
    if (!token?.trim()) {
      throw new BadRequestException('Token is required');
    }

    let decoded: string;
    try {
      decoded = this.decryptUrlSafe(token.trim());
    } catch {
      throw new BadRequestException(invalidMessage);
    }

    const dotIndex = decoded.indexOf('.');
    if (dotIndex <= 0) {
      throw new BadRequestException(invalidMessage);
    }

    const verificationId = decoded.slice(0, dotIndex);
    const rawSecret = decoded.slice(dotIndex + 1);
    const record = await this.notificationsRepository.findVerificationCodeById(verificationId);

    if (
      !record ||
      record.verification_type !== expectedType ||
      record.channel !== NotificationChannel.EMAIL
    ) {
      throw new BadRequestException(invalidMessage);
    }

    const expectedSecret = this.decryptVerificationCode(record.encrypted_code);
    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    const providedBuf = Buffer.from(rawSecret, 'utf8');

    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new BadRequestException(invalidMessage);
    }

    return { record };
  }

  private decryptUrlSafe(token: string): string {
    try {
      return this.decryptAesGcm(token, 'base64url', '.', 'Invalid verification link');
    } catch {
      throw new BadRequestException('Invalid verification link');
    }
  }
}
