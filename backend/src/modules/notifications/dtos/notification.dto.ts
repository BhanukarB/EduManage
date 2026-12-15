import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationRecordType,
  NotificationTemplateStatus,
} from '../enums/notification.enum';

export class SendNotificationRecipientDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  recipientUserId!: string;

  @ApiProperty({ enum: NotificationChannel, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(NotificationChannel, { each: true })
  channels!: NotificationChannel[];

  @ApiProperty({
    description: 'Map of NotificationChannel numeric key to destination address (e.g. { "1": "user@example.com" })',
    type: Object,
  })
  @IsObject()
  recipientAddresses!: Record<string, string>;

  @ApiPropertyOptional({
    description: 'Optional channel-specific payload map keyed by NotificationChannel',
    type: Object,
  })
  @IsOptional()
  @IsObject()
  channelPayloads?: Record<string, Record<string, unknown>>;
}

export class SendNotificationDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orgId?: string;

  @ApiPropertyOptional({ enum: NotificationRecordType, default: NotificationRecordType.GENERAL })
  @IsOptional()
  @IsEnum(NotificationRecordType)
  notificationType?: NotificationRecordType;

  @ApiPropertyOptional({ example: 'WELCOME_EMAIL' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  templateCode?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  templateData?: Record<string, string | number | boolean>;

  @ApiPropertyOptional({ example: 'Class schedule updated' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'Your Monday session starts at 9:00 AM.' })
  @IsOptional()
  @IsString()
  message?: string;

  @ApiPropertyOptional({ example: 'welcome:user-123' })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @ApiProperty({ type: [SendNotificationRecipientDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SendNotificationRecipientDto)
  recipients!: SendNotificationRecipientDto[];
}

export class CreateNotificationTemplateDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  orgId?: string | null;

  @ApiProperty({ example: 'WELCOME_EMAIL' })
  @IsString()
  @IsNotEmpty()
  templateCode!: string;

  @ApiProperty({ example: 'Welcome to {{orgName}}' })
  @IsString()
  @IsNotEmpty()
  titleTemplate!: string;

  @ApiProperty({ example: 'Hello {{firstName}}, your account is ready.' })
  @IsString()
  @IsNotEmpty()
  messageTemplate!: string;

  @ApiProperty({ enum: NotificationChannel })
  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;
}

export class UpdateNotificationTemplateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  titleTemplate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  messageTemplate?: string;

  @ApiPropertyOptional({ enum: NotificationTemplateStatus })
  @IsOptional()
  @IsInt()
  @IsEnum(NotificationTemplateStatus)
  status?: NotificationTemplateStatus;
}

export class NotificationDeliveryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  notificationId!: string;

  @ApiProperty({ enum: NotificationChannel })
  channel!: NotificationChannel;

  @ApiProperty()
  recipientAddress!: string;

  @ApiProperty({ enum: NotificationDeliveryStatus })
  status!: NotificationDeliveryStatus;

  @ApiPropertyOptional({ nullable: true })
  providerMessageId!: string | null;

  @ApiProperty()
  retryCount!: number;

  @ApiPropertyOptional({ nullable: true })
  sentAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;
}

export class NotificationDispatchResultDto {
  @ApiProperty({ format: 'uuid' })
  notificationId!: string;

  @ApiProperty({ format: 'uuid' })
  recipientUserId!: string;

  @ApiProperty()
  deduplicated!: boolean;

  @ApiProperty({ type: [NotificationDeliveryResponseDto] })
  deliveries!: NotificationDeliveryResponseDto[];
}

export class VerifyEmailTokenDto {
  @ApiProperty({ description: 'Encrypted verification token from the verification email link' })
  @IsString()
  @IsNotEmpty()
  token!: string;
}

export class VerifyEmailResponseDto {
  @ApiProperty()
  verified!: boolean;

  @ApiProperty({ enum: ['verified', 'already_verified'] })
  status!: 'verified' | 'already_verified';

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional()
  requiresPasswordUpdate?: boolean;

  @ApiPropertyOptional({ description: 'Short-lived encrypted token to authorize password update' })
  passwordUpdateToken?: string;
}

export class CompleteVerificationPasswordDto {
  @ApiProperty({ description: 'Short-lived password update token issued after email verification' })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ description: 'New password (8 to 72 characters)', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword!: string;
}

export class CompleteVerificationPasswordResponseDto {
  @ApiProperty()
  updated!: boolean;

  @ApiProperty()
  message!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'user@example.com' })
  @IsEmail()
  @IsNotEmpty()
  email!: string;
}

export class ForgotPasswordResponseDto {
  @ApiProperty({ example: true })
  sent!: boolean;

  @ApiProperty({ example: 'If an account with that email exists, we have sent a password reset link.' })
  message!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'Encrypted password reset token from email link' })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ description: 'New password (8 to 72 characters)', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  newPassword!: string;
}

export class UpdateFcmTokenDto {
  @ApiProperty({ description: 'Firebase Cloud Messaging device registration token' })
  @IsString()
  @IsNotEmpty()
  fcmToken!: string;

  @ApiPropertyOptional({ example: 'web', description: 'Optional device platform (web, android, ios)' })
  @IsOptional()
  @IsString()
  deviceType?: string;
}

export class GetNotificationsQueryDto {
  @ApiPropertyOptional({
    type: Boolean,
    description: 'When true, returns only unread notifications',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  unreadOnly?: boolean;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  offset?: number;
}
