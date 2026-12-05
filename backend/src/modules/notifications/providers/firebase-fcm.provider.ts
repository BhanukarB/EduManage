import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type Credential,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '../../../logger';
import {
  FcmProvider,
  FcmSendRequest,
  FcmSendResult,
} from '../interfaces/notification.interface';
import { NOTIFICATION_CONFIG, type NotificationConfig } from '../notifications.config';

const FCM_MULTICAST_BATCH_SIZE = 500;
const INVALID_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

@Injectable()
export class FirebaseFcmProvider implements FcmProvider {
  private readonly logger = new Logger(FirebaseFcmProvider.name);
  private messaging: Messaging | null = null;
  private initialized = false;

  constructor(
    @Optional() @Inject(NOTIFICATION_CONFIG) private readonly config?: NotificationConfig,
  ) {}

  async sendToTokens(request: FcmSendRequest): Promise<FcmSendResult> {
    const acceptedAt = new Date();
    const tokens = Array.from(
      new Set(request.tokens.map((token) => token.trim()).filter(Boolean)),
    );

    if (!tokens.length) {
      return {
        successCount: 0,
        failureCount: 0,
        messageIds: [],
        invalidTokens: [],
        acceptedAt,
      };
    }

    const messaging = this.getMessaging();
    if (!messaging) {
      return {
        successCount: 0,
        failureCount: 0,
        messageIds: [],
        invalidTokens: [],
        acceptedAt,
      };
    }

    const messageIds: string[] = [];
    const invalidTokens: string[] = [];
    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < tokens.length; i += FCM_MULTICAST_BATCH_SIZE) {
      const batch = tokens.slice(i, i + FCM_MULTICAST_BATCH_SIZE);
      const response = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: {
          title: request.title,
          body: request.body,
          ...(request.imageUrl ? { imageUrl: request.imageUrl } : {}),
        },
        ...(request.data ? { data: request.data } : {}),
      });

      successCount += response.successCount;
      failureCount += response.failureCount;

      response.responses.forEach((item, index) => {
        if (item.success && item.messageId) {
          messageIds.push(item.messageId);
          return;
        }
        const code = item.error?.code;
        if (code && INVALID_TOKEN_ERROR_CODES.has(code)) {
          invalidTokens.push(batch[index]);
        } else if (item.error) {
          this.logger.warn(
            `FCM send failed for token index ${index}: ${code ?? item.error.message}`,
          );
        }
      });
    }

    return {
      successCount,
      failureCount,
      messageIds,
      invalidTokens,
      acceptedAt,
    };
  }

  private getMessaging(): Messaging | null {
    if (this.initialized) {
      return this.messaging;
    }
    this.initialized = true;

    const fcmEnabled =
      this.config?.fcmEnabled ??
      (process.env.FCM_ENABLED?.trim().toLowerCase() === 'true');
    if (!fcmEnabled) {
      this.logger.log('FCM_ENABLED is false; skipping Firebase Admin initialization');
      return null;
    }

    try {
      const apps = getApps();
      const existingApp = apps.find((app) => app.name === 'edbook-fcm') ?? apps[0];
      if (existingApp) {
        this.messaging = getMessaging(existingApp);
        return this.messaging;
      }

      const projectId =
        this.config?.firebaseProjectId || process.env.FIREBASE_PROJECT_ID?.trim() || undefined;
      const rawCredsPath =
        this.config?.googleApplicationCredentials ||
        process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

      let credential: Credential;
      if (rawCredsPath) {
        const resolvedPath = path.isAbsolute(rawCredsPath)
          ? rawCredsPath
          : path.resolve(process.cwd(), rawCredsPath);
        if (!fs.existsSync(resolvedPath)) {
          this.logger.warn(
            `GOOGLE_APPLICATION_CREDENTIALS file not found at ${resolvedPath}; FCM push disabled`,
          );
          return null;
        }
        const serviceAccount = JSON.parse(
          fs.readFileSync(resolvedPath, 'utf8'),
        ) as ServiceAccount;
        credential = cert(serviceAccount);
      } else {
        credential = applicationDefault();
      }

      const app = initializeApp(
        {
          credential,
          ...(projectId ? { projectId } : {}),
        },
        'edbook-fcm',
      );
      this.messaging = getMessaging(app);
      return this.messaging;
    } catch (error) {
      this.logger.error('Failed to initialize Firebase Admin SDK for FCM', error);
      return null;
    }
  }
}
