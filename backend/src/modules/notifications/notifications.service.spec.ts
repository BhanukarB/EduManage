import { afterEach, beforeEach, describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BadRequestException,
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
import { EmailNotificationStrategy } from './strategies/email-notification.strategy';
import { InAppNotificationStrategy } from './strategies/in-app-notification.strategy';
import { EmailTemplateRenderer } from './templates/email-template.renderer';

const TEST_CONFIG: NotificationConfig = {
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
        (!unreadOnly || !row.is_read),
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
    assert.deepEqual(repo.verifiedUserIds, ['user-99']);

    const alreadyVerified = await service.verifyEmailToken(linkMatch[1]);
    assert.equal(alreadyVerified.verified, true);
    assert.equal(alreadyVerified.status, 'already_verified');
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
