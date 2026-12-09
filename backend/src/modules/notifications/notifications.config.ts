export const NOTIFICATION_CONFIG = Symbol('NOTIFICATION_CONFIG');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_MAILJET_TIMEOUT_MS = 10_000;
const DEFAULT_MAILJET_VERIFICATION_TEMPLATE_ID = 8605712;
const DEFAULT_MAILJET_PASSWORD_RESET_TEMPLATE_ID = 8605764;

export type EmailProviderType = 'ses' | 'mailjet';

export interface NotificationConfig {
  emailProvider: EmailProviderType;
  region: string;
  fromEmail: string;
  fromName: string;
  replyToEmail?: string;
  configurationSetName?: string;
  mailjetApiKey?: string;
  mailjetSecretKey?: string;
  mailjetTimeoutMs?: number;
  mailjetVerificationTemplateId?: number;
  mailjetPasswordResetTemplateId?: number;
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
  const rawProvider = process.env.EMAIL_PROVIDER?.trim().toLowerCase() || 'ses';
  if (rawProvider !== 'ses' && rawProvider !== 'mailjet') {
    throw new Error(
      `Invalid EMAIL_PROVIDER: "${process.env.EMAIL_PROVIDER}". Supported values are "ses" and "mailjet".`,
    );
  }
  const emailProvider: EmailProviderType = rawProvider;

  const region = process.env.AWS_SES_REGION?.trim() || process.env.AWS_REGION?.trim() || '';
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

  let fromEmail = '';
  let fromName = 'EdBook';
  let replyToEmail: string | undefined;
  let mailjetApiKey: string | undefined;
  let mailjetSecretKey: string | undefined;
  let mailjetTimeoutMs: number | undefined;
  let mailjetVerificationTemplateId: number | undefined;
  let mailjetPasswordResetTemplateId: number | undefined;

  if (emailProvider === 'mailjet') {
    mailjetApiKey = process.env.MAILJET_API_KEY?.trim() || undefined;
    mailjetSecretKey = process.env.MAILJET_SECRET_KEY?.trim() || undefined;
    fromEmail = process.env.MAILJET_FROM_EMAIL?.trim() ?? '';
    fromName = process.env.MAILJET_FROM_NAME?.trim() || 'EdBook';
    replyToEmail = process.env.MAILJET_REPLY_TO_EMAIL?.trim() || undefined;
    mailjetTimeoutMs = Number(process.env.MAILJET_TIMEOUT_MS ?? DEFAULT_MAILJET_TIMEOUT_MS);
    const rawTemplateId = process.env.MAILJET_VERIFICATION_TEMPLATE_ID?.trim();
    mailjetVerificationTemplateId = rawTemplateId
      ? Number(rawTemplateId)
      : DEFAULT_MAILJET_VERIFICATION_TEMPLATE_ID;
    const rawPasswordResetTemplateId = process.env.MAILJET_PASSWORD_RESET_TEMPLATE_ID?.trim();
    mailjetPasswordResetTemplateId = rawPasswordResetTemplateId
      ? Number(rawPasswordResetTemplateId)
      : DEFAULT_MAILJET_PASSWORD_RESET_TEMPLATE_ID;

    if (!mailjetApiKey) {
      throw new Error('Missing required environment variable: MAILJET_API_KEY');
    }
    if (!mailjetSecretKey) {
      throw new Error('Missing required environment variable: MAILJET_SECRET_KEY');
    }
    if (!fromEmail) {
      throw new Error('Missing required environment variable: MAILJET_FROM_EMAIL');
    }
    if (!EMAIL_REGEX.test(fromEmail)) {
      throw new Error(`Invalid email format in MAILJET_FROM_EMAIL: "${fromEmail}"`);
    }
    if (replyToEmail && !EMAIL_REGEX.test(replyToEmail)) {
      throw new Error(`Invalid email format in MAILJET_REPLY_TO_EMAIL: "${replyToEmail}"`);
    }
    if (!Number.isFinite(mailjetTimeoutMs) || mailjetTimeoutMs <= 0) {
      throw new Error('MAILJET_TIMEOUT_MS must be a positive number');
    }
    if (!Number.isInteger(mailjetVerificationTemplateId) || mailjetVerificationTemplateId <= 0) {
      throw new Error('MAILJET_VERIFICATION_TEMPLATE_ID must be a positive integer');
    }
    if (!Number.isInteger(mailjetPasswordResetTemplateId) || mailjetPasswordResetTemplateId <= 0) {
      throw new Error('MAILJET_PASSWORD_RESET_TEMPLATE_ID must be a positive integer');
    }
  } else {
    fromEmail = process.env.AWS_SES_FROM_EMAIL?.trim() ?? '';
    fromName = process.env.AWS_SES_FROM_NAME?.trim() || 'EdBook';
    replyToEmail = process.env.AWS_SES_REPLY_TO_EMAIL?.trim() || undefined;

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
    emailProvider,
    region,
    fromEmail,
    fromName,
    replyToEmail,
    configurationSetName,
    mailjetApiKey,
    mailjetSecretKey,
    mailjetTimeoutMs,
    mailjetVerificationTemplateId,
    mailjetPasswordResetTemplateId,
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
