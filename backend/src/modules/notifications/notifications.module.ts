import { Global, Module } from '@nestjs/common';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { AuthModule } from '../auth/auth.module';
import { RbacModule } from '../rbac/rbac.module';
import {
  EMAIL_PROVIDER,
  EmailProvider,
  FCM_PROVIDER,
  NOTIFICATION_STRATEGIES,
  NotificationStrategy,
  SES_CLIENT,
} from './interfaces/notification.interface';
import { NotificationFactory } from './notification.factory';
import {
  loadNotificationConfig,
  NOTIFICATION_CONFIG,
  type NotificationConfig,
} from './notifications.config';
import { NotificationsController } from './notifications.controller';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { AwsSesEmailProvider } from './providers/aws-ses-email.provider';
import { FirebaseFcmProvider } from './providers/firebase-fcm.provider';
import { MailjetEmailProvider } from './providers/mailjet-email.provider';
import { EmailNotificationStrategy } from './strategies/email-notification.strategy';
import { InAppNotificationStrategy } from './strategies/in-app-notification.strategy';
import { EmailTemplateRenderer } from './templates/email-template.renderer';

export function createEmailProvider(
  config: NotificationConfig,
  sesClient?: SESv2Client | null,
): EmailProvider {
  if (config.emailProvider === 'mailjet') {
    return new MailjetEmailProvider(config);
  }
  if (!sesClient) {
    throw new Error('SES_CLIENT is required when EMAIL_PROVIDER=ses');
  }
  return new AwsSesEmailProvider(sesClient, config);
}

@Global()
@Module({
  imports: [AuthModule, RbacModule],
  controllers: [NotificationsController],
  providers: [
    {
      provide: NOTIFICATION_CONFIG,
      useFactory: (): NotificationConfig => loadNotificationConfig(),
    },
    {
      provide: SES_CLIENT,
      useFactory: (config: NotificationConfig): SESv2Client | null =>
        config.emailProvider === 'ses' ? new SESv2Client({ region: config.region }) : null,
      inject: [NOTIFICATION_CONFIG],
    },
    {
      provide: EMAIL_PROVIDER,
      useFactory: (
        config: NotificationConfig,
        sesClient: SESv2Client | null,
      ): EmailProvider => createEmailProvider(config, sesClient),
      inject: [NOTIFICATION_CONFIG, SES_CLIENT],
    },
    {
      provide: FCM_PROVIDER,
      useClass: FirebaseFcmProvider,
    },
    EmailNotificationStrategy,
    InAppNotificationStrategy,
    {
      provide: NOTIFICATION_STRATEGIES,
      useFactory: (
        emailStrategy: EmailNotificationStrategy,
        inAppStrategy: InAppNotificationStrategy,
      ): NotificationStrategy[] => [emailStrategy, inAppStrategy],
      inject: [EmailNotificationStrategy, InAppNotificationStrategy],
    },
    NotificationFactory,
    EmailTemplateRenderer,
    NotificationsRepository,
    NotificationsService,
  ],
  exports: [NotificationsService, NotificationFactory, EmailTemplateRenderer],
})
export class NotificationsModule {}
