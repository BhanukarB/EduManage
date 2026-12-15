import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions as RequirePermissions } from '../../utils/decorators/permission.decorator';
import {
  CreateEventNotificationFormatAPI,
  DeleteEventNotificationFormatAPI,
  GetAllNotificationFormatsAPI,
  GetEventNotificationFormatAPI,
  UpdateEventNotificationFormatAPI,
  UpdateFcmTokenAPI,
  RemoveFcmTokenAPI,
  GetUnreadCountAPI,
} from '../../utils/routes/notification.routes';
import {
  CompleteVerificationPasswordDto,
  CompleteVerificationPasswordResponseDto,
  CreateNotificationTemplateDto,
  ForgotPasswordDto,
  ForgotPasswordResponseDto,
  GetNotificationsQueryDto,
  NotificationDispatchResultDto,
  ResetPasswordDto,
  SendNotificationDto,
  UpdateFcmTokenDto,
  UpdateNotificationTemplateDto,
  VerifyEmailResponseDto,
  VerifyEmailTokenDto,
} from './dtos/notification.dto';
import {
  NotificationRow,
  NotificationTemplateRow,
  UserFcmTokenRow,
} from './interfaces/notification.interface';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Controller('notification')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('verify-email')
  @ApiOperation({ summary: 'Verify a user email address using an encrypted verification token' })
  @ApiResponse({ status: 201, type: VerifyEmailResponseDto })
  verifyEmailPost(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: VerifyEmailTokenDto,
  ): Promise<VerifyEmailResponseDto> {
    return this.notificationsService.verifyEmailToken(body.token);
  }

  @Get('verify-email')
  @ApiOperation({ summary: 'Verify a user email address using an encrypted query token' })
  @ApiResponse({ status: 200, type: VerifyEmailResponseDto })
  verifyEmailGet(@Query('token') token: string): Promise<VerifyEmailResponseDto> {
    return this.notificationsService.verifyEmailToken(token);
  }

  @Post('verify-email/password')
  @ApiOperation({ summary: 'Set or update user password using a post-verification token' })
  @ApiResponse({ status: 201, type: CompleteVerificationPasswordResponseDto })
  completeVerificationPassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: CompleteVerificationPasswordDto,
  ): Promise<CompleteVerificationPasswordResponseDto> {
    return this.notificationsService.completeVerificationPasswordUpdate(
      body.token,
      body.newPassword,
    );
  }

  @Post('forgot-password')
  @ApiOperation({ summary: 'Send a password reset email if an account exists for the email address' })
  @ApiResponse({ status: 201, type: ForgotPasswordResponseDto })
  forgotPassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: ForgotPasswordDto,
  ): Promise<ForgotPasswordResponseDto> {
    return this.notificationsService.requestPasswordReset(body.email);
  }

  @Post('reset-password')
  @ApiOperation({ summary: 'Reset user password using a password reset email token' })
  @ApiResponse({ status: 201, type: CompleteVerificationPasswordResponseDto })
  resetPassword(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: ResetPasswordDto,
  ): Promise<CompleteVerificationPasswordResponseDto> {
    return this.notificationsService.resetPasswordWithToken(
      body.token,
      body.newPassword,
    );
  }

  @Post('send')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Send a notification through one or more channels' })
  @ApiResponse({ status: 201, type: [NotificationDispatchResultDto] })
  sendNotification(
    @Req() req: { user: { uid: string; orgId?: string | null } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SendNotificationDto,
  ): Promise<NotificationDispatchResultDto[]> {
    return this.notificationsService.sendFromDto(body, {
      id: req.user.uid,
      orgId: req.user.orgId ?? null,
    });
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'List notifications for the authenticated user' })
  getUserNotifications(
    @Req() req: { user: { uid: string; orgId?: string | null } },
    @Query(new ValidationPipe({ transform: true, whitelist: true }))
    query: GetNotificationsQueryDto,
  ): Promise<NotificationRow[]> {
    return this.notificationsService.getUserNotifications(
      req.user.uid,
      req.user.orgId,
      Boolean(query.unreadOnly),
      query.limit,
      query.offset,
    );
  }

  @Get(GetUnreadCountAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Count unread in-app notifications for the authenticated user' })
  unreadCount(@Req() req: { user: { uid: string; orgId?: string | null } }): Promise<{ count: number }> {
    return this.notificationsService.unreadCount(req.user.uid, req.user.orgId);
  }

  @Patch('read-all')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Mark all notifications as read for the authenticated user' })
  markAllAsRead(
    @Req() req: { user: { uid: string; orgId?: string | null } },
  ): Promise<{ updated: number }> {
    return this.notificationsService.markAllAsRead(req.user.uid, req.user.orgId);
  }

  @Patch(':id/read')
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Mark a notification as read' })
  markAsRead(
    @Req() req: { user: { uid: string; orgId?: string | null } },
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<NotificationRow> {
    return this.notificationsService.markAsRead(id, req.user.uid, req.user.orgId);
  }

  @Put(UpdateFcmTokenAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Register or update the authenticated user FCM device token' })
  updateFcmToken(
    @Req() req: { user: { uid: string } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: UpdateFcmTokenDto,
  ): Promise<UserFcmTokenRow> {
    return this.notificationsService.registerFcmToken(
      req.user.uid,
      body.fcmToken,
      body.deviceType ?? null,
    );
  }

  @Delete(RemoveFcmTokenAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: 'Deregister this device for the authenticated user' })
  removeFcmToken(
    @Req() req: { user: { uid: string } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: UpdateFcmTokenDto,
  ): Promise<void> {
    return this.notificationsService.removeFcmToken(req.user.uid, body.fcmToken);
  }

  @Post(CreateEventNotificationFormatAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermissions(...CreateEventNotificationFormatAPI.permissions)
  @ApiOperation({ summary: 'Create a notification template' })
  createTemplate(
    @Req() req: { user: { uid: string; orgId?: string | null } },
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: CreateNotificationTemplateDto,
  ): Promise<NotificationTemplateRow> {
    return this.notificationsService.createTemplate(body, {
      id: req.user.uid,
      orgId: req.user.orgId ?? null,
    });
  }

  @Get(GetAllNotificationFormatsAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermissions(...GetAllNotificationFormatsAPI.permissions)
  @ApiOperation({ summary: 'List notification templates' })
  getAllTemplates(
    @Req() req: { user: { orgId?: string | null } },
  ): Promise<NotificationTemplateRow[]> {
    return this.notificationsService.getAllTemplates(req.user.orgId);
  }

  @Get(GetEventNotificationFormatAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermissions(...GetEventNotificationFormatAPI.permissions)
  @ApiOperation({ summary: 'Get a notification template by ID' })
  getTemplateById(@Param('id', new ParseUUIDPipe()) id: string): Promise<NotificationTemplateRow> {
    return this.notificationsService.getTemplateById(id);
  }

  @Put(UpdateEventNotificationFormatAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermissions(...UpdateEventNotificationFormatAPI.permissions)
  @ApiOperation({ summary: 'Update a notification template' })
  updateTemplate(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    body: UpdateNotificationTemplateDto,
  ): Promise<NotificationTemplateRow> {
    return this.notificationsService.updateTemplate(id, body);
  }

  @Delete(DeleteEventNotificationFormatAPI.path)
  @ApiBearerAuth()
  @UseGuards(AuthGuard, PermissionsGuard)
  @RequirePermissions(...DeleteEventNotificationFormatAPI.permissions)
  @ApiOperation({ summary: 'Delete a notification template' })
  deleteTemplate(@Param('id', new ParseUUIDPipe()) id: string): Promise<{ deleted: true }> {
    return this.notificationsService.deleteTemplate(id);
  }
}
