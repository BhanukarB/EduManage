import { afterEach, beforeEach, describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventCode,
  NotificationRecordType,
  NotificationTemplateStatus,
} from './enums/notification.enum';
import {
  EmailProvider,
  FcmProvider,
  FcmSendRequest,
  FcmSendResult,
  InAppNotificationAudience,
  NotificationDeliveryResult,
  NotificationDeliveryRow,
  NotificationRow,
  NotificationTemplateRow,
  UserFcmTokenRow,
} from './interfaces/notification.interface';
import { loadNotificationConfig, NotificationConfig } from './notifications.config';
import { NotificationFactory } from './notification.factory';
import {
  CreateNotificationRecordInput,
  CreatedNotificationWithDeliveries,
  CreateVerificationCodeInput,
  NotificationsRepository,
  UserVerificationContext,
  VerificationCodeRow,
} from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { AwsSesEmailProvider } from './providers/aws-ses-email.provider';
import { MailjetEmailProvider } from './providers/mailjet-email.provider';
import { EmailNotificationStrategy } from './strategies/email-notification.strategy';
import { InAppNotificationStrategy } from './strategies/in-app-notification.strategy';
import { EmailTemplateRenderer } from './templates/email-template.renderer';

const TEST_CONFIG: NotificationConfig = {
  emailProvider: 'ses',
  region: 'ap-southeast-2',
  fromEmail: 'noreply@edbook.in',
  fromName: 'EdBook',
  logoUrl: 'https://edbook.in/edbook-logo.png',
  frontendUrl: 'http://localhost:3000',
  verificationLinkTtlDays: 7,
  verificationCodeSecret: 'test-verification-secret',
  maxRetries: 2,
  emailRateLimitMax: 5,
  emailRateLimitWindowMs: 60_000,
};

function makeMockSesClient(options?: { failCount?: number }): {
  client: SESv2Client;
  sentCommands: SendEmailCommand[];
} {
  let remainingFailures = options?.failCount ?? 0;
  const sentCommands: SendEmailCommand[] = [];
  const client = new SESv2Client({
    region: 'ap-southeast-2',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });

  client.send = (async (command: unknown) => {
    sentCommands.push(command as SendEmailCommand);
    if (remainingFailures > 0) {
      remainingFailures -= 1;
      throw new Error('Transient SES error');
    }
    return { MessageId: `ses-msg-${sentCommands.length}` };
  }) as unknown as typeof client.send;

  return { client, sentCommands };
}

class InMemoryNotificationsRepository extends NotificationsRepository {
  public notifications: NotificationRow[] = [];
  public deliveries: NotificationDeliveryRow[] = [];
  public templates: NotificationTemplateRow[] = [];
  public verificationCodes: VerificationCodeRow[] = [];
  public verifiedUserIds: string[] = [];
  public userContexts = new Map<string, UserVerificationContext>();
  public updatedPasswordHashes = new Map<string, string>();
  public fcmTokens: UserFcmTokenRow[] = [];
  public audienceUsers = new Map<string, string[]>();

  override async createNotificationWithDeliveries(
    input: CreateNotificationRecordInput,
  ): Promise<CreatedNotificationWithDeliveries> {
    const notification: NotificationRow = {
      id: `notif-${this.notifications.length + 1}`,
      org_id: input.orgId,
      recipient_user_id: input.recipientUserId,
      title: input.title ?? null,
      message: input.message,
      metadata: input.metadata ?? null,
      notification_type: input.notificationType,
      is_read: false,
      read_at: null,
      created_at: new Date(),
    };
    this.notifications.push(notification);

    const createdDeliveries: NotificationDeliveryRow[] = input.deliveries.map((d, idx) => {
      const row: NotificationDeliveryRow = {
        id: `deliv-${this.deliveries.length + idx + 1}`,
        notification_id: notification.id,
        channel: d.channel,
        recipient_address: d.recipientAddress,
        status: NotificationDeliveryStatus.PENDING,
        provider_message_id: null,
        retry_count: 0,
        sent_at: null,
        created_at: new Date(),
      };
      this.deliveries.push(row);
      return row;
    });

    return { notification, deliveries: createdDeliveries };
  }

  override async markDeliverySent(
    deliveryId: string,
    providerMessageId: string | null,
    retryCount: number,
    sentAt: Date,
  ): Promise<NotificationDeliveryRow | undefined> {
    const row = this.deliveries.find((d) => d.id === deliveryId);
    if (!row) return undefined;
    row.status = NotificationDeliveryStatus.SENT;
    row.provider_message_id = providerMessageId;
    row.retry_count = retryCount;
    row.sent_at = sentAt;
    return row;
  }

  override async markDeliveryFailed(
    deliveryId: string,
    retryCount: number,
  ): Promise<NotificationDeliveryRow | undefined> {
    const row = this.deliveries.find((d) => d.id === deliveryId);
    if (!row) return undefined;
    row.status = NotificationDeliveryStatus.FAILED;
    row.retry_count = retryCount;
    return row;
  }

  override async findActiveTemplate(
    templateCode: string,
    channel: NotificationChannel,
    orgId?: string | null,
  ): Promise<NotificationTemplateRow | undefined> {
    return (
      this.templates.find(
        (t) =>
          t.template_code === templateCode &&
          t.channel === channel &&
          t.status === NotificationTemplateStatus.ACTIVE &&
          t.org_id === orgId,
      ) ??
      this.templates.find(
        (t) =>
          t.template_code === templateCode &&
          t.channel === channel &&
          t.status === NotificationTemplateStatus.ACTIVE &&
          t.org_id === null,
      )
    );
  }

  override async createVerificationCode(
    input: CreateVerificationCodeInput,
  ): Promise<VerificationCodeRow> {
    const row: VerificationCodeRow = {
      id: input.id ?? `vc-${this.verificationCodes.length + 1}`,
      user_id: input.userId,
      channel: input.channel,
      verification_type: input.verificationType,
      encrypted_code: input.encryptedCode,
      created_at: new Date(),
      expires_at: input.expiresAt,
      verified_at: null,
    };
    this.verificationCodes.push(row);
    return row;
  }

  override async findVerificationCodeById(id: string): Promise<VerificationCodeRow | undefined> {
    return this.verificationCodes.find((row) => row.id === id);
  }

  override async findLatestPendingVerificationCode(
    userId: string,
    verificationType: number,
    channel: NotificationChannel,
  ): Promise<VerificationCodeRow | undefined> {
    return [...this.verificationCodes]
      .reverse()
      .find(
        (row) =>
          row.user_id === userId &&
          row.verification_type === verificationType &&
          row.channel === channel &&
          row.verified_at === null &&
          row.expires_at.getTime() > Date.now(),
      );
  }

  override async markVerificationCodeAndEmailVerified(
    verificationCodeId: string,
    userId: string,
  ): Promise<void> {
    const row = this.verificationCodes.find((r) => r.id === verificationCodeId);
    if (row) {
      row.verified_at = new Date();
    }
    this.verifiedUserIds.push(userId);
  }

  override async updateUserPasswordHash(userId: string, passwordHash: string): Promise<boolean> {
    this.updatedPasswordHashes.set(userId, passwordHash);
    return true;
  }

  override async findUserByEmailForPasswordReset(email: string): Promise<{
    userId: string;
    fullName: string;
    emailId: string;
    orgId: string | null;
  } | undefined> {
    for (const ctx of this.userContexts.values()) {
      if (ctx.emailId && ctx.emailId.toLowerCase() === email.trim().toLowerCase()) {
        return {
          userId: ctx.userId,
          fullName: ctx.fullName,
          emailId: ctx.emailId,
          orgId: ctx.orgId,
        };
      }
    }
    return undefined;
  }

  override async resetUserPasswordWithVerification(
    verificationCodeId: string,
    userId: string,
    passwordHash: string,
  ): Promise<boolean> {
    const row = this.verificationCodes.find(
      (r) => r.id === verificationCodeId && r.verified_at === null,
    );
    if (!row) {
      return false;
    }
    row.verified_at = new Date();
    this.updatedPasswordHashes.set(userId, passwordHash);
    return true;
  }

  override async findUserVerificationContext(
    userId: string,
  ): Promise<UserVerificationContext | undefined> {
    return this.userContexts.get(userId);
  }

  override async upsertFcmToken(
    userId: string,
    token: string,
    deviceType?: string | null,
  ): Promise<UserFcmTokenRow> {
    const existing = this.fcmTokens.find((row) => row.token === token);
    if (existing) {
      existing.user_id = userId;
      existing.device_type = deviceType ?? null;
      existing.is_active = true;
      existing.updated_at = new Date();
      return existing;
    }
    const created: UserFcmTokenRow = {
      id: `fcm-${this.fcmTokens.length + 1}`,
      user_id: userId,
      token,
      device_type: deviceType ?? null,
      is_active: true,
      created_at: new Date(),
      updated_at: new Date(),
    };
    this.fcmTokens.push(created);
    return created;
  }

  override async findActiveFcmTokensByUserIds(userIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    for (const row of this.fcmTokens) {
      if (!row.is_active || !userIds.includes(row.user_id)) continue;
      const list = map.get(row.user_id) ?? [];
      list.push(row.token);
      map.set(row.user_id, list);
    }
    return map;
  }

  override async deactivateFcmTokens(tokens: string[]): Promise<void> {
    for (const row of this.fcmTokens) {
      if (tokens.includes(row.token)) {
        row.is_active = false;
      }
    }
  }

  override async resolveAudienceUserIds(
    _orgId: string,
    audience: InAppNotificationAudience,
  ): Promise<string[]> {
    const key =
      audience.type === 'CLASS_SUBJECT'
        ? `CLASS_SUBJECT:${audience.classId}:${audience.subjectId ?? 'all'}`
        : audience.type;
    return this.audienceUsers.get(key) ?? [];
  }

  override async findUserNotifications(
    recipientUserId: string,
    orgId?: string | null,
    unreadOnly = false,
  ): Promise<NotificationRow[]> {
    return this.notifications.filter(
      (row) =>
        row.recipient_user_id === recipientUserId &&
        (!orgId || row.org_id === orgId) &&
        (!unreadOnly || !row.is_read) &&
        this.deliveries.some(
          (d) => d.notification_id === row.id && d.channel === NotificationChannel.IN_APP,
        ),
    );
  }

  override async markNotificationRead(
    notificationId: string,
    recipientUserId: string,
  ): Promise<NotificationRow | undefined> {
    const row = this.notifications.find(
      (n) => n.id === notificationId && n.recipient_user_id === recipientUserId,
    );
    if (!row) return undefined;
    row.is_read = true;
    row.read_at = new Date();
    return row;
  }
}

describe('NotificationsModule architecture', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.EMAIL_PROVIDER;
    delete process.env.MAILJET_API_KEY;
    delete process.env.MAILJET_SECRET_KEY;
    delete process.env.MAILJET_FROM_EMAIL;
    delete process.env.MAILJET_FROM_NAME;
    process.env.AWS_SES_REGION = 'ap-southeast-2';
    process.env.AWS_SES_FROM_EMAIL = 'noreply@edbook.in';
    process.env.AWS_SES_FROM_NAME = 'EdBook';
    process.env.EMAIL_RATE_LIMIT_MAX = '5';
    process.env.EMAIL_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.NOTIFICATION_MAX_RETRIES = '2';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('loadNotificationConfig validates required SES env vars', () => {
    const config = loadNotificationConfig();
    assert.equal(config.region, 'ap-southeast-2');
    assert.equal(config.fromEmail, 'noreply@edbook.in');
    assert.equal(config.fromName, 'EdBook');

    delete process.env.AWS_SES_FROM_EMAIL;
    assert.throws(() => loadNotificationConfig(), /AWS_SES_FROM_EMAIL/);

    process.env.AWS_SES_FROM_EMAIL = 'not-an-email';
    assert.throws(() => loadNotificationConfig(), /Invalid email format/);
  });

  it('NotificationFactory resolves EMAIL strategy and rejects unimplemented channels', () => {
    const { client } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);

    assert.equal(factory.getStrategy(NotificationChannel.EMAIL), emailStrategy);
    assert.deepEqual(factory.getSupportedChannels(), [NotificationChannel.EMAIL]);
    assert.throws(() => factory.getStrategy(NotificationChannel.SMS), BadRequestException);
  });

  it('AwsSesEmailProvider formats FromEmailAddress with AWS_SES_FROM_NAME', async () => {
    const { client, sentCommands } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);

    const result = await provider.sendEmail({
      to: 'student@example.com',
      subject: 'Hello',
      textBody: 'Body',
    });

    assert.equal(result.providerMessageId, 'ses-msg-1');
    assert.equal(sentCommands[0].input.FromEmailAddress, '"EdBook" <noreply@edbook.in>');
  });

  it('EmailNotificationStrategy validates addresses and renders templates', () => {
    const stubProvider: EmailProvider = {
      sendEmail: async (): Promise<NotificationDeliveryResult> => ({
        providerMessageId: 'msg-1',
        acceptedAt: new Date(),
      }),
    };
    const strategy = new EmailNotificationStrategy(stubProvider);

    assert.throws(
      () =>
        strategy.validate({
          recipientAddress: 'not-an-email',
          title: 'Test',
          message: 'Body',
        }),
      BadRequestException,
    );

    const rendered = strategy.renderTemplate(
      {
        titleTemplate: 'Welcome to {{orgName}}',
        messageTemplate: 'Hi {{name}}, your code is {{code}}.',
      },
      { orgName: 'Cedar Grove', name: 'Asha', code: 42 },
    );

    assert.equal(rendered.title, 'Welcome to Cedar Grove');
    assert.equal(rendered.message, 'Hi Asha, your code is 42.');
  });

  it('NotificationsService sends email via SESv2, records delivery, and deduplicates idempotencyKey', async () => {
    const { client, sentCommands } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo);

    const first = await service.sendNotification({
      orgId: 'org-1',
      title: 'Welcome',
      message: 'Hello there',
      idempotencyKey: 'welcome-user-1',
      recipients: [
        {
          recipientUserId: 'user-1',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'user1@example.com' },
        },
      ],
    });

    assert.equal(first.length, 1);
    assert.equal(first[0].deduplicated, false);
    assert.equal(first[0].deliveries[0].status, NotificationDeliveryStatus.SENT);
    assert.equal(first[0].deliveries[0].providerMessageId, 'ses-msg-1');
    assert.equal(sentCommands.length, 1);

    const second = await service.sendNotification({
      orgId: 'org-1',
      title: 'Welcome',
      message: 'Hello there',
      idempotencyKey: 'welcome-user-1',
      recipients: [
        {
          recipientUserId: 'user-1',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'user1@example.com' },
        },
      ],
    });

    assert.equal(second[0].deduplicated, true);
    assert.equal(sentCommands.length, 1);
  });

  it('NotificationsService retries transient failures and marks SENT when retry succeeds', async () => {
    const { client, sentCommands } = makeMockSesClient({ failCount: 1 });
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo);

    const result = await service.sendNotification({
      orgId: 'org-1',
      title: 'Retry Test',
      message: 'Testing transient retry',
      recipients: [
        {
          recipientUserId: 'user-2',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'user2@example.com' },
        },
      ],
    });

    assert.equal(sentCommands.length, 2);
    assert.equal(result[0].deliveries[0].status, NotificationDeliveryStatus.SENT);
    assert.equal(result[0].deliveries[0].retryCount, 1);
  });

  it('NotificationsService enforces per-channel rate limits and supports template rendering', async () => {
    process.env.EMAIL_RATE_LIMIT_MAX = '1';
    const { client } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    repo.templates.push({
      id: 'tpl-1',
      org_id: null,
      template_code: 'FEE_DUE',
      title_template: 'Fee Reminder for {{student}}',
      message_template: 'Amount due: {{amount}}',
      channel: NotificationChannel.EMAIL,
      status: NotificationTemplateStatus.ACTIVE,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const service = new NotificationsService(factory, repo);

    const ok = await service.sendNotification({
      orgId: 'org-1',
      templateCode: 'FEE_DUE',
      templateData: { student: 'Rohan', amount: 500 },
      recipients: [
        {
          recipientUserId: 'user-3',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'parent@example.com' },
        },
      ],
    });
    assert.equal(ok[0].deliveries[0].status, NotificationDeliveryStatus.SENT);
    assert.equal(repo.notifications[0].message, 'Amount due: 500');

    await assert.rejects(
      () =>
        service.sendNotification({
          orgId: 'org-1',
          title: 'Second',
          message: 'Should be rate limited',
          recipients: [
            {
              recipientUserId: 'user-3',
              channels: [NotificationChannel.EMAIL],
              recipientAddresses: { [NotificationChannel.EMAIL]: 'parent@example.com' },
            },
          ],
        }),
      (err: unknown) =>
        err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    );
  });

  it('sendUserVerificationEmail renders HBS template with 7-day verification link, encrypts token, and verifies it', async () => {
    const { client, sentCommands } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    repo.userContexts.set('user-99', {
      userId: 'user-99',
      fullName: 'Asha Sharma',
      emailId: 'asha@cedargrove.example',
      orgId: 'org-1',
      organisationName: 'Cedar Grove School',
      roleName: 'student',
      enrollmentId: 'CG-2026-001',
    });

    const service = new NotificationsService(
      factory,
      repo,
      new EmailTemplateRenderer(),
      TEST_CONFIG,
    );

    const dispatch = await service.sendUserVerificationEmail({ userId: 'user-99' });
    assert.equal(dispatch[0].deliveries[0].status, NotificationDeliveryStatus.SENT);
    assert.equal(repo.verificationCodes.length, 1);

    const ttlMs = repo.verificationCodes[0].expires_at.getTime() - repo.verificationCodes[0].created_at.getTime();
    assert.ok(ttlMs >= 6.9 * 24 * 60 * 60 * 1000 && ttlMs <= 7.1 * 24 * 60 * 60 * 1000);

    const html = sentCommands[0].input.Content?.Raw?.Data
      ? Buffer.from(sentCommands[0].input.Content.Raw.Data).toString('utf8')
      : sentCommands[0].input.Content?.Simple?.Body?.Html?.Data ?? '';
    const decodedHtml = sentCommands[0].input.Content?.Raw?.Data
      ? (() => {
          const raw = Buffer.from(sentCommands[0].input.Content.Raw.Data).toString('utf8');
          assert.match(raw, /Content-ID: <edbook-logo>/);
          assert.match(raw, /filename="edbook-logo\.png"/);
          const htmlPartMatch = raw.match(/Content-Type: text\/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n\r\n/);
          assert.ok(htmlPartMatch, 'Expected base64 HTML part in raw MIME email');
          return Buffer.from(htmlPartMatch[1].replace(/\r\n/g, ''), 'base64').toString('utf8');
        })()
      : html;

    assert.match(decodedHtml, /cid:edbook-logo/);
    assert.match(decodedHtml, /Asha Sharma/);
    assert.match(decodedHtml, /CG-2026-001/);
    assert.match(decodedHtml, /Student/);
    assert.match(decodedHtml, /Cedar Grove School/);
    assert.match(decodedHtml, /Verify Email/);

    const linkMatch = decodedHtml.match(/http:\/\/localhost:3000\/verify-email\?token=([^"&<]+)/);
    assert.ok(linkMatch, 'Expected verification link with encrypted token in rendered HTML');

    await assert.rejects(
      () => service.verifyEmailToken('invalid.token.value'),
      BadRequestException,
    );

    const verified = await service.verifyEmailToken(linkMatch[1]);
    assert.equal(verified.verified, true);
    assert.equal(verified.status, 'verified');
    assert.equal(verified.requiresPasswordUpdate, true);
    assert.ok(verified.passwordUpdateToken);
    assert.deepEqual(repo.verifiedUserIds, ['user-99']);

    const passwordUpdate = await service.completeVerificationPasswordUpdate(
      verified.passwordUpdateToken,
      'NewSecurePass@2026',
    );
    assert.equal(passwordUpdate.updated, true);
    assert.ok(repo.updatedPasswordHashes.get('user-99'));

    // Token cannot be reused once password is updated
    await assert.rejects(
      () =>
        service.completeVerificationPasswordUpdate(
          verified.passwordUpdateToken as string,
          'AnotherPass@2026',
        ),
      BadRequestException,
    );

    const alreadyVerified = await service.verifyEmailToken(linkMatch[1]);
    assert.equal(alreadyVerified.verified, true);
    assert.equal(alreadyVerified.status, 'already_verified');
    assert.equal(alreadyVerified.requiresPasswordUpdate, false);
    assert.equal(alreadyVerified.passwordUpdateToken, undefined);

    // Verification emails must not appear as in-app notifications
    const inAppNotifications = await service.getUserNotifications('user-99', 'org-1', false);
    assert.equal(inAppNotifications.length, 0);
  });

  it('InAppNotificationStrategy sends via FCM when tokens exist and falls back to DB-only when none exist', async () => {
    const sentRequests: FcmSendRequest[] = [];
    const mockFcmProvider: FcmProvider = {
      async sendToTokens(request: FcmSendRequest): Promise<FcmSendResult> {
        sentRequests.push(request);
        return {
          successCount: request.tokens.length,
          failureCount: 0,
          messageIds: ['projects/edbook-14941/messages/1'],
          invalidTokens: [],
          acceptedAt: new Date(),
        };
      },
    };

    const strategy = new InAppNotificationStrategy(mockFcmProvider);
    assert.equal(strategy.channel, NotificationChannel.IN_APP);

    const dbOnlyResult = await strategy.send({
      recipientAddress: 'in-app',
      title: 'New Study Material',
      message: 'Algebra notes uploaded',
      payload: { tokens: [] },
    });
    assert.equal(dbOnlyResult.providerMessageId, 'in-app-db-only');
    assert.equal(sentRequests.length, 0);

    const fcmResult = await strategy.send({
      recipientAddress: 'token-123456789012345678901',
      title: 'New Study Material',
      message: 'Algebra notes uploaded',
      payload: {
        tokens: ['token-123456789012345678901'],
        data: { classId: 'class-1' },
        eventCode: NotificationEventCode.STUDY_MATERIAL_UPLOADED,
      },
    });
    assert.equal(fcmResult.providerMessageId, 'projects/edbook-14941/messages/1');
    assert.equal(sentRequests.length, 1);
    assert.deepEqual(sentRequests[0].tokens, ['token-123456789012345678901']);
    assert.equal(sentRequests[0].data?.eventCode, NotificationEventCode.STUDY_MATERIAL_UPLOADED);
  });

  it('NotificationsService.triggerInAppEvent resolves audience, sends FCM, persists notifications, and deactivates invalid tokens', async () => {
    const sentRequests: FcmSendRequest[] = [];
    const mockFcmProvider: FcmProvider = {
      async sendToTokens(request: FcmSendRequest): Promise<FcmSendResult> {
        sentRequests.push(request);
        const invalidTokens = request.tokens.filter((t) => t.includes('stale'));
        return {
          successCount: request.tokens.length - invalidTokens.length,
          failureCount: invalidTokens.length,
          messageIds: ['fcm-msg-1'],
          invalidTokens,
          acceptedAt: new Date(),
        };
      },
    };

    const inAppStrategy = new InAppNotificationStrategy(mockFcmProvider);
    const factory = new NotificationFactory([inAppStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo, undefined, TEST_CONFIG);

    await repo.upsertFcmToken('student-1', 'valid-fcm-token-student-1-abc', 'web');
    await repo.upsertFcmToken('student-1', 'stale-fcm-token-student-1-xyz', 'web');
    repo.audienceUsers.set('CLASS_SUBJECT:class-1:sub-1', ['student-1', 'student-2', 'teacher-1']);

    const results = await service.triggerInAppEvent({
      orgId: 'org-1',
      eventCode: NotificationEventCode.STUDY_MATERIAL_UPLOADED,
      notificationType: NotificationRecordType.ACADEMIC,
      title: 'New Study Material: Quadratic Equations',
      message: 'Prof. Rao uploaded study material for "Quadratic Equations".',
      audience: {
        type: 'CLASS_SUBJECT',
        branchId: 'branch-1',
        classId: 'class-1',
        subjectId: 'sub-1',
      },
      excludeUserIds: ['teacher-1'],
      data: {
        classId: 'class-1',
        subjectId: 'sub-1',
        link: '/my-classes',
      },
      idempotencyKey: 'study-material:mat-1',
    });

    assert.equal(results.length, 2);
    assert.equal(repo.notifications.length, 2);
    assert.equal(repo.notifications[0].title, 'New Study Material: Quadratic Equations');
    assert.equal(repo.notifications[0].metadata?.eventCode, NotificationEventCode.STUDY_MATERIAL_UPLOADED);
    assert.equal(sentRequests.length, 1);
    assert.equal(repo.fcmTokens.find((t) => t.token.includes('stale'))?.is_active, false);
    assert.equal(repo.fcmTokens.find((t) => t.token.includes('valid'))?.is_active, true);

    const emptyResults = await service.triggerInAppEvent({
      orgId: 'org-1',
      eventCode: NotificationEventCode.STUDY_MATERIAL_UPLOADED,
      title: 'Empty group',
      message: 'No students enrolled',
      audience: {
        type: 'CLASS_SUBJECT',
        branchId: 'branch-1',
        classId: 'class-empty',
        subjectId: 'sub-1',
      },
    });
    assert.deepEqual(emptyResults, []);

    const unreadBefore = await service.getUserNotifications('student-1', 'org-1', true);
    assert.equal(unreadBefore.length, 1);

    await service.markAsRead(unreadBefore[0].id, 'student-1');

    const unreadAfter = await service.getUserNotifications('student-1', 'org-1', true);
    assert.equal(unreadAfter.length, 0);

    const allAfter = await service.getUserNotifications('student-1', 'org-1', false);
    assert.equal(allAfter.length, 1);
    assert.equal(allAfter[0].is_read, true);
  });

  it('NotificationsService reuses active templates per channel across multiple recipients (BE-02)', async () => {
    process.env.EMAIL_RATE_LIMIT_MAX = '100';
    const { client, sentCommands } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    repo.templates.push({
      id: 'tpl-org',
      org_id: 'org-1',
      template_code: 'FEE_DUE',
      title_template: 'Fee Reminder for {{student}}',
      message_template: 'Amount due: {{amount}}',
      channel: NotificationChannel.EMAIL,
      status: NotificationTemplateStatus.ACTIVE,
      created_at: new Date(),
      updated_at: new Date(),
    });

    let templateLookups = 0;
    const originalFind = repo.findActiveTemplate.bind(repo);
    repo.findActiveTemplate = async (templateCode, channel, orgId) => {
      templateLookups += 1;
      return originalFind(templateCode, channel, orgId);
    };

    const service = new NotificationsService(factory, repo);
    const results = await service.sendNotification({
      orgId: 'org-1',
      templateCode: 'FEE_DUE',
      templateData: { student: 'Aarav', amount: '500' },
      recipients: [
        {
          recipientUserId: 'u-1',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'u1@example.com' },
        },
        {
          recipientUserId: 'u-2',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'u2@example.com' },
        },
        {
          recipientUserId: 'u-3',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'u3@example.com' },
        },
      ],
    });

    assert.equal(templateLookups, 1);
    assert.equal(results.length, 3);
    assert.equal(sentCommands.length, 3);
    assert.deepEqual(
      results.map((r) => r.recipientUserId),
      ['u-1', 'u-2', 'u-3'],
    );
  });

  it('NotificationsService prunes expired rate-limit and idempotency entries without evicting active ones (BE-03)', async () => {
    process.env.EMAIL_RATE_LIMIT_MAX = '1';
    const { client } = makeMockSesClient();
    const provider = new AwsSesEmailProvider(client, TEST_CONFIG);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo);

    const internal = service as unknown as {
      rateLimitWindows: Map<string, { timestamps: number[]; expiresAt: number }>;
      idempotencyCache: Map<string, { expiresAt: number; results: unknown[] }>;
      lastRateLimitPruneAt: number;
      lastIdempotencyPruneAt: number;
    };

    const now = Date.now();
    internal.rateLimitWindows.set('1:stale@example.com', {
      timestamps: [now - 120_000],
      expiresAt: now - 60_000,
    });
    internal.rateLimitWindows.set('1:active@example.com', {
      timestamps: [now],
      expiresAt: now + 60_000,
    });
    internal.idempotencyCache.set('stale-key', {
      expiresAt: now - 10_000,
      results: [],
    });
    internal.idempotencyCache.set('active-key', {
      expiresAt: now + 60_000,
      results: [],
    });
    internal.lastRateLimitPruneAt = 0;
    internal.lastIdempotencyPruneAt = 0;

    await service.sendNotification({
      orgId: 'org-1',
      title: 'Cache Prune Test',
      message: 'Testing expiry cleanup',
      idempotencyKey: 'fresh-key',
      recipients: [
        {
          recipientUserId: 'u-fresh',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'fresh@example.com' },
        },
      ],
    });

    assert.equal(internal.rateLimitWindows.has('1:stale@example.com'), false);
    assert.equal(internal.rateLimitWindows.has('1:active@example.com'), true);
    assert.equal(internal.idempotencyCache.has('stale-key'), false);
    assert.equal(internal.idempotencyCache.has('active-key'), true);
    assert.equal(internal.idempotencyCache.has('fresh-key'), true);

    // Verify exceeding CACHE_PRUNE_SIZE_THRESHOLD does not rescan on every subsequent call
    const largeNow = Date.now();
    for (let i = 0; i < 600; i += 1) {
      internal.rateLimitWindows.set(`1:bulk-${i}@example.com`, {
        timestamps: [largeNow],
        expiresAt: largeNow + 60_000,
      });
    }
    internal.lastRateLimitPruneAt = 0;
    await service.sendNotification({
      orgId: 'org-1',
      title: 'Adaptive Threshold Test 1',
      message: 'First trigger above threshold',
      recipients: [
        {
          recipientUserId: 'u-bulk-1',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'bulk1@example.com' },
        },
      ],
    });
    const pruneAtAfterFirst = internal.lastRateLimitPruneAt;
    await service.sendNotification({
      orgId: 'org-1',
      title: 'Adaptive Threshold Test 2',
      message: 'Should skip full scan',
      recipients: [
        {
          recipientUserId: 'u-bulk-2',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'bulk2@example.com' },
        },
      ],
    });
    assert.equal(internal.lastRateLimitPruneAt, pruneAtAfterFirst);
  });
});

describe('MailjetEmailProvider & provider selection', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  const MAILJET_TEST_CONFIG: NotificationConfig = {
    emailProvider: 'mailjet',
    region: '',
    fromEmail: 'support@edbook.in',
    fromName: 'EdBook',
    replyToEmail: 'reply@edbook.in',
    mailjetApiKey: 'mj-test-key',
    mailjetSecretKey: 'mj-test-secret',
    mailjetTimeoutMs: 50,
    logoUrl: 'https://edbook.in/edbook-logo.png',
    frontendUrl: 'http://localhost:3000',
    verificationLinkTtlDays: 7,
    verificationCodeSecret: 'test-verification-secret',
    maxRetries: 2,
    emailRateLimitMax: 5,
    emailRateLimitWindowMs: 60_000,
  };

  beforeEach(() => {
    delete process.env.EMAIL_PROVIDER;
    delete process.env.AWS_SES_REGION;
    delete process.env.AWS_REGION;
    delete process.env.AWS_SES_FROM_EMAIL;
    delete process.env.AWS_SES_FROM_NAME;
    delete process.env.AWS_SES_REPLY_TO_EMAIL;
    delete process.env.MAILJET_API_KEY;
    delete process.env.MAILJET_SECRET_KEY;
    delete process.env.MAILJET_FROM_EMAIL;
    delete process.env.MAILJET_FROM_NAME;
    delete process.env.MAILJET_REPLY_TO_EMAIL;
    delete process.env.MAILJET_TIMEOUT_MS;
    process.env.NOTIFICATION_MAX_RETRIES = '2';
    process.env.EMAIL_RATE_LIMIT_MAX = '5';
    process.env.EMAIL_RATE_LIMIT_WINDOW_MS = '60000';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  it('selects SES by default and validates only the selected provider config', () => {
    process.env.AWS_SES_REGION = 'ap-southeast-2';
    process.env.AWS_SES_FROM_EMAIL = 'noreply@edbook.in';

    const sesConfig = loadNotificationConfig();
    assert.equal(sesConfig.emailProvider, 'ses');

    // Mailjet does not require AWS SES variables
    delete process.env.AWS_SES_REGION;
    delete process.env.AWS_SES_FROM_EMAIL;
    process.env.EMAIL_PROVIDER = 'mailjet';
    process.env.MAILJET_API_KEY = 'mj-key';
    process.env.MAILJET_SECRET_KEY = 'mj-secret';
    process.env.MAILJET_FROM_EMAIL = 'support@edbook.in';

    const mjConfig = loadNotificationConfig();
    assert.equal(mjConfig.emailProvider, 'mailjet');
    assert.equal(mjConfig.fromEmail, 'support@edbook.in');
    assert.equal(mjConfig.fromName, 'EdBook');
    assert.equal(mjConfig.mailjetApiKey, 'mj-key');
    assert.equal(mjConfig.mailjetSecretKey, 'mj-secret');

    // Missing Mailjet credentials throws when EMAIL_PROVIDER=mailjet
    delete process.env.MAILJET_SECRET_KEY;
    assert.throws(() => loadNotificationConfig(), /MAILJET_SECRET_KEY/);

    // Invalid EMAIL_PROVIDER throws
    process.env.EMAIL_PROVIDER = 'unknown-provider';
    assert.throws(() => loadNotificationConfig(), /Invalid EMAIL_PROVIDER/);
  });

  it('sends email via Mailjet v3.1 with Basic auth, CC, BCC, single Reply-To, and inline attachments', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          Messages: [
            {
              Status: 'success',
              To: [
                {
                  Email: 'student@example.com',
                  MessageUUID: 'mj-uuid-123',
                  MessageID: 987654321,
                },
              ],
            },
          ],
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            Date: 'Wed, 09 Dec 2026 05:00:00 GMT',
          },
        },
      );
    }) as typeof fetch;

    const provider = new MailjetEmailProvider(MAILJET_TEST_CONFIG);
    const logoBuffer = Buffer.from('fake-png-bytes');
    const result = await provider.sendEmail({
      to: 'student@example.com',
      subject: 'Welcome to EdBook',
      textBody: 'Plain text body',
      htmlBody: '<p><img src="cid:edbook-logo" /> Welcome</p>',
      cc: ['cc1@example.com'],
      bcc: ['bcc1@example.com'],
      replyTo: ['first@edbook.in', 'second@edbook.in'],
      inlineAttachments: [
        {
          cid: 'edbook-logo',
          filename: 'edbook-logo.png',
          contentType: 'image/png',
          content: logoBuffer,
        },
      ],
    });

    assert.equal(capturedUrl, 'https://api.mailjet.com/v3.1/send');
    assert.equal(capturedInit?.method, 'POST');

    const headers = capturedInit?.headers as Record<string, string>;
    const expectedAuth = `Basic ${Buffer.from('mj-test-key:mj-test-secret').toString('base64')}`;
    assert.equal(headers.Authorization, expectedAuth);
    assert.equal(headers['Content-Type'], 'application/json');

    const body = JSON.parse(String(capturedInit?.body)) as {
      Messages: Array<{
        From: { Email: string; Name?: string };
        To: Array<{ Email: string }>;
        Cc?: Array<{ Email: string }>;
        Bcc?: Array<{ Email: string }>;
        ReplyTo?: { Email: string };
        Subject: string;
        TextPart?: string;
        HTMLPart?: string;
        InlinedAttachments?: Array<{
          ContentType: string;
          Filename: string;
          ContentID: string;
          Base64Content: string;
        }>;
      }>;
    };

    assert.equal(body.Messages.length, 1);
    const msg = body.Messages[0];
    assert.deepEqual(msg.From, { Email: 'support@edbook.in', Name: 'EdBook' });
    assert.deepEqual(msg.To, [{ Email: 'student@example.com' }]);
    assert.deepEqual(msg.Cc, [{ Email: 'cc1@example.com' }]);
    assert.deepEqual(msg.Bcc, [{ Email: 'bcc1@example.com' }]);
    // Single-address Reply-To limitation: uses first address only
    assert.deepEqual(msg.ReplyTo, { Email: 'first@edbook.in' });
    assert.equal(msg.Subject, 'Welcome to EdBook');
    assert.equal(msg.TextPart, 'Plain text body');
    assert.equal(msg.HTMLPart, '<p><img src="cid:edbook-logo" /> Welcome</p>');
    assert.deepEqual(msg.InlinedAttachments, [
      {
        ContentType: 'image/png',
        Filename: 'edbook-logo.png',
        ContentID: 'edbook-logo',
        Base64Content: logoBuffer.toString('base64'),
      },
    ]);

    assert.equal(result.providerMessageId, 'mj-uuid-123');
    assert.equal(result.acceptedAt.toISOString(), '2026-12-09T05:00:00.000Z');
  });

  it('throws BadGatewayException on invalid Mailjet credentials (HTTP 401/403)', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ErrorMessage: 'API key authentication/authorization failure.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const provider = new MailjetEmailProvider(MAILJET_TEST_CONFIG);
    await assert.rejects(
      () =>
        provider.sendEmail({
          to: 'student@example.com',
          subject: 'Auth test',
          textBody: 'Body',
        }),
      (err: unknown) => {
        assert.ok(err instanceof BadGatewayException);
        assert.match(err.message, /401/);
        assert.doesNotMatch(err.message, /mj-test-key|mj-test-secret/);
        return true;
      },
    );
  });

  it('throws GatewayTimeoutException when Mailjet request times out', async () => {
    globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      })) as typeof fetch;

    const provider = new MailjetEmailProvider(MAILJET_TEST_CONFIG);
    await assert.rejects(
      () =>
        provider.sendEmail({
          to: 'student@example.com',
          subject: 'Timeout test',
          textBody: 'Body',
        }),
      (err: unknown) => err instanceof GatewayTimeoutException,
    );
  });

  it('handles Mailjet rate limits (429), HTTP 500, and message-level errors, and preserves NotificationsService retries', async () => {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ ErrorMessage: 'Too many requests' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (callCount === 2) {
        return new Response(
          JSON.stringify({
            Messages: [
              {
                Status: 'error',
                Errors: [{ ErrorCode: 'mj-0002', ErrorMessage: 'Invalid recipient' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          Messages: [
            {
              Status: 'success',
              To: [{ Email: 'student@example.com', MessageID: 555666777 }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const provider = new MailjetEmailProvider(MAILJET_TEST_CONFIG);

    // Direct provider calls do not retry internally
    await assert.rejects(
      () => provider.sendEmail({ to: 'student@example.com', subject: 'Rate limit', textBody: 'Body' }),
      (err: unknown) => err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    );
    await assert.rejects(
      () => provider.sendEmail({ to: 'student@example.com', subject: 'Msg error', textBody: 'Body' }),
      (err: unknown) => err instanceof BadGatewayException && /mj-0002/.test(err.message),
    );
    assert.equal(callCount, 2);

    // NotificationsService retries transient Mailjet failure and succeeds on retry
    callCount = 0;
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo, new EmailTemplateRenderer(), MAILJET_TEST_CONFIG);

    const results = await service.sendNotification({
      orgId: 'org-1',
      title: 'Retry test',
      message: 'Body',
      recipients: [
        {
          recipientUserId: 'user-mj-1',
          channels: [NotificationChannel.EMAIL],
          recipientAddresses: { [NotificationChannel.EMAIL]: 'student@example.com' },
        },
      ],
    });

    assert.equal(callCount, 3);
    assert.equal(results[0].deliveries[0].status, NotificationDeliveryStatus.SENT);
    assert.equal(results[0].deliveries[0].providerMessageId, '555666777');
    assert.equal(results[0].deliveries[0].retryCount, 2);
  });

  it('sendUserVerificationEmail uses Mailjet TemplateID 8605712 with Variables when EMAIL_PROVIDER=mailjet', async () => {
    interface CapturedMailjetBody {
      Messages: Array<{
        TemplateID?: number;
        TemplateLanguage?: boolean;
        Variables?: Record<string, unknown>;
        HTMLPart?: string;
        TextPart?: string;
        InlinedAttachments?: unknown[];
      }>;
    }
    let capturedBody: CapturedMailjetBody | undefined;

    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as CapturedMailjetBody;
      return new Response(
        JSON.stringify({
          Messages: [
            {
              Status: 'success',
              To: [{ Email: 'asha@example.com', MessageUUID: 'mj-tpl-1' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const mjConfig: NotificationConfig = {
      ...MAILJET_TEST_CONFIG,
      mailjetVerificationTemplateId: 8605712,
    };
    const provider = new MailjetEmailProvider(mjConfig);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    const service = new NotificationsService(factory, repo, new EmailTemplateRenderer(), mjConfig);

    await service.sendUserVerificationEmail({
      userId: 'user-mj-verify',
      orgId: 'org-1',
      name: 'Asha Sharma',
      emailId: 'asha@example.com',
      enrollmentId: 'CG-2026-002',
      role: 'student',
      organisation: 'Cedar Grove School',
    });

    if (!capturedBody) {
      throw new Error('Expected Mailjet request body to be captured');
    }
    const msg = capturedBody.Messages[0];
    assert.equal(msg.TemplateID, 8605712);
    assert.equal(msg.TemplateLanguage, true);
    assert.equal(msg.HTMLPart, undefined);
    assert.equal(msg.TextPart, undefined);
    assert.equal(msg.InlinedAttachments, undefined);
    assert.equal(msg.Variables?.name, 'Asha Sharma');
    assert.equal(msg.Variables?.enrollmentId, 'CG-2026-002');
    assert.equal(msg.Variables?.role, 'Student');
    assert.equal(msg.Variables?.organisation, 'Cedar Grove School');
    assert.equal(msg.Variables?.expiresInDays, 7);

    const verificationUrl = String(msg.Variables?.verificationUrl ?? '');
    const tokenMatch = verificationUrl.match(/\/verify-email\?token=([^&]+)/);
    assert.ok(tokenMatch, 'Expected verificationUrl with encrypted token');

    const verified = await service.verifyEmailToken(tokenMatch[1]);
    assert.equal(verified.verified, true);
    assert.equal(verified.requiresPasswordUpdate, true);
    assert.ok(verified.passwordUpdateToken);
    assert.deepEqual(repo.verifiedUserIds, ['user-mj-verify']);

    const passwordResult = await service.completeVerificationPasswordUpdate(
      verified.passwordUpdateToken,
      'StrongPass@2026',
    );
    assert.equal(passwordResult.updated, true);
    assert.ok(repo.updatedPasswordHashes.get('user-mj-verify'));
  });

  it('requestPasswordReset renders password-reset.hbs, sends link, resets password once, and hides unknown emails', async () => {
    const capturedHtmlMessages: string[] = [];
    const mockSesClient = {
      send: async (command: {
        input: { Content?: { Simple?: { Subject?: { Data?: string }; Body?: { Html?: { Data?: string } } } } };
      }) => {
        const html = command.input.Content?.Simple?.Body?.Html?.Data;
        if (html) {
          capturedHtmlMessages.push(html);
        }
        return { MessageId: 'ses-reset-1' };
      },
      destroy: () => undefined,
    };

    const testConfig: NotificationConfig = {
      emailProvider: 'ses',
      region: 'ap-southeast-2',
      fromEmail: 'noreply@edbook.in',
      fromName: 'EdBook',
      logoUrl: 'https://edbook.in/edbook-logo.png',
      frontendUrl: 'http://localhost:3000',
      verificationLinkTtlDays: 7,
      verificationCodeSecret: 'test-reset-secret',
      maxRetries: 0,
      emailRateLimitMax: 60,
      emailRateLimitWindowMs: 60_000,
    };

    const provider = new AwsSesEmailProvider(mockSesClient as never, testConfig);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    repo.userContexts.set('user-reset-1', {
      userId: 'user-reset-1',
      fullName: 'Rohan Verma',
      emailId: 'rohan@cedargrove.example',
      orgId: 'org-1',
      organisationName: 'Cedar Grove School',
      roleName: 'teacher',
      enrollmentId: null,
    });

    const service = new NotificationsService(factory, repo, new EmailTemplateRenderer(), testConfig);

    const unknownResult = await service.requestPasswordReset('nobody@cedargrove.example');
    assert.equal(unknownResult.sent, true);
    assert.equal(capturedHtmlMessages.length, 0);

    const resetRequest = await service.requestPasswordReset('rohan@cedargrove.example');
    assert.equal(resetRequest.sent, true);
    assert.equal(capturedHtmlMessages.length, 1);

    const htmlBody = capturedHtmlMessages[0];
    assert.match(htmlBody, /Reset your password/);
    assert.match(htmlBody, /Rohan Verma/);
    const tokenMatch = htmlBody.match(/http:\/\/localhost:3000\/reset-password\?token=([A-Za-z0-9_.-]+)/);
    assert.ok(tokenMatch, 'Expected reset-password URL with token in email body');

    const resetResult = await service.resetPasswordWithToken(tokenMatch[1], 'NewSecurePass@2026');
    assert.equal(resetResult.updated, true);
    assert.ok(repo.updatedPasswordHashes.get('user-reset-1'));

    await assert.rejects(
      () => service.resetPasswordWithToken(tokenMatch[1], 'AnotherPass@2026'),
      /already been used/,
    );
  });

  it('requestPasswordReset uses Mailjet TemplateID 8605764 with Variables when EMAIL_PROVIDER=mailjet', async () => {
    type CapturedMailjetBody = {
      Messages: Array<{
        TemplateID?: number;
        TemplateLanguage?: boolean;
        HTMLPart?: string;
        TextPart?: string;
        Variables?: Record<string, unknown>;
      }>;
    };
    let capturedBody: CapturedMailjetBody | undefined;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as CapturedMailjetBody;
      return new Response(
        JSON.stringify({
          Messages: [
            {
              Status: 'success',
              To: [{ Email: 'rohan@cedargrove.example', MessageUUID: 'mj-reset-1' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const mjConfig: NotificationConfig = {
      ...MAILJET_TEST_CONFIG,
      mailjetPasswordResetTemplateId: 8605764,
    };
    const provider = new MailjetEmailProvider(mjConfig);
    const emailStrategy = new EmailNotificationStrategy(provider);
    const factory = new NotificationFactory([emailStrategy]);
    const repo = new InMemoryNotificationsRepository();
    repo.userContexts.set('user-mj-reset', {
      userId: 'user-mj-reset',
      fullName: 'Rohan Verma',
      emailId: 'rohan@cedargrove.example',
      orgId: 'org-1',
      organisationName: 'Cedar Grove School',
      roleName: 'teacher',
      enrollmentId: null,
    });
    const service = new NotificationsService(factory, repo, new EmailTemplateRenderer(), mjConfig);

    const res = await service.requestPasswordReset('rohan@cedargrove.example');
    assert.equal(res.sent, true);

    if (!capturedBody) {
      throw new Error('Expected Mailjet request body to be captured');
    }
    const msg = capturedBody.Messages[0];
    assert.equal(msg.TemplateID, 8605764);
    assert.equal(msg.TemplateLanguage, true);
    assert.equal(msg.HTMLPart, undefined);
    assert.equal(msg.TextPart, undefined);
    assert.equal(msg.Variables?.name, 'Rohan Verma');
    assert.equal(msg.Variables?.emailId, 'rohan@cedargrove.example');
    assert.equal(msg.Variables?.expiresInMinutes, 30);
    assert.match(String(msg.Variables?.resetUrl ?? ''), /\/reset-password\?token=/);
  });
});
