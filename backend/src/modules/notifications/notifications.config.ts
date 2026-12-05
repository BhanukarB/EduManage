export const NOTIFICATION_CONFIG = Symbol('NOTIFICATION_CONFIG');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface NotificationConfig {
  region: string;
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  configurationSetName?: string;
  logoUrl: string;
  frontendUrl: string;
  verificationLinkTtlDays: number;
  verificationCodeSecret: string;
  maxRetries: number;
  emailRateLimitMax: number;
  emailRateLimitWindowMs: number;
  fcmEnabled?: boolean;
  firebaseProjectId?: string;
  googleApplicationCredentials?: string;
  inAppRateLimitMax?: number;
  inAppRateLimitWindowMs?: number;
}

export function loadNotificationConfig(): NotificationConfig {
  const region = process.env.AWS_SES_REGION?.trim() || process.env.AWS_REGION?.trim() || '';
  const fromEmail = process.env.AWS_SES_FROM_EMAIL?.trim() ?? '';
  const fromName = process.env.AWS_SES_FROM_NAME?.trim() || 'EdBook';
  const replyToEmail = process.env.AWS_SES_REPLY_TO_EMAIL?.trim() || undefined;
  const configurationSetName = process.env.AWS_SES_CONFIGURATION_SET?.trim() || undefined;
  const frontendUrl =
    (process.env.FRONTEND_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
  const logoUrl =
    process.env.EDBOOK_LOGO_URL?.trim() ||
    `${frontendUrl}/edbook-logo.png`;
  const verificationLinkTtlDays = Number(process.env.VERIFICATION_LINK_TTL_DAYS ?? 7);
  const verificationCodeSecret =
    process.env.VERIFICATION_CODE_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    'edbook-dev-verification-secret';
  const maxRetries = Number(process.env.NOTIFICATION_MAX_RETRIES ?? 2);
  const emailRateLimitMax = Number(process.env.EMAIL_RATE_LIMIT_MAX ?? 60);
  const emailRateLimitWindowMs = Number(process.env.EMAIL_RATE_LIMIT_WINDOW_MS ?? 60_000);
  const fcmEnabled = process.env.FCM_ENABLED?.trim().toLowerCase() === 'true';
  const firebaseProjectId = process.env.FIREBASE_PROJECT_ID?.trim() || undefined;
  const googleApplicationCredentials = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() || undefined;
  const inAppRateLimitMax = Number(process.env.IN_APP_RATE_LIMIT_MAX ?? 120);
  const inAppRateLimitWindowMs = Number(process.env.IN_APP_RATE_LIMIT_WINDOW_MS ?? 60_000);

  if (!region) {
    throw new Error('Missing required environment variable: AWS_SES_REGION (or AWS_REGION)');
  }
  if (!fromEmail) {
    throw new Error('Missing required environment variable: AWS_SES_FROM_EMAIL');
  }
  if (!EMAIL_REGEX.test(fromEmail)) {
    throw new Error(`Invalid email format in AWS_SES_FROM_EMAIL: "${fromEmail}"`);
  }
  if (replyToEmail && !EMAIL_REGEX.test(replyToEmail)) {
    throw new Error(`Invalid email format in AWS_SES_REPLY_TO_EMAIL: "${replyToEmail}"`);
  }
  if (!Number.isFinite(maxRetries) || maxRetries < 0) {
    throw new Error('NOTIFICATION_MAX_RETRIES must be a non-negative number');
  }
  if (!Number.isFinite(emailRateLimitMax) || emailRateLimitMax <= 0) {
    throw new Error('EMAIL_RATE_LIMIT_MAX must be a positive number');
  }
  if (!Number.isFinite(emailRateLimitWindowMs) || emailRateLimitWindowMs <= 0) {
    throw new Error('EMAIL_RATE_LIMIT_WINDOW_MS must be a positive number');
  }

  if (!Number.isFinite(verificationLinkTtlDays) || verificationLinkTtlDays <= 0) {
    throw new Error('VERIFICATION_LINK_TTL_DAYS must be a positive number');
  }

  return {
    region,
    fromEmail,
    fromName,
    replyToEmail,
    configurationSetName,
    logoUrl,
    frontendUrl,
    verificationLinkTtlDays,
    verificationCodeSecret,
    maxRetries,
    emailRateLimitMax,
    emailRateLimitWindowMs,
    fcmEnabled,
    firebaseProjectId,
    googleApplicationCredentials,
    inAppRateLimitMax,
    inAppRateLimitWindowMs,
  };
}
