import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import knexConnection from '../../db/connector/knex';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationTemplateStatus,
  VerificationType,
} from './enums/notification.enum';
import {
  InAppNotificationAudience,
  NotificationDeliveryRow,
  NotificationRow,
  NotificationTemplateRow,
  UserFcmTokenRow,
} from './interfaces/notification.interface';

export interface CreateNotificationRecordInput {
  orgId: string;
  recipientUserId: string;
  title?: string | null;
  message: string;
  metadata?: Record<string, unknown> | null;
  notificationType: number;
  deliveries: Array<{
    channel: NotificationChannel;
    recipientAddress: string;
  }>;
}

export interface CreatedNotificationWithDeliveries {
  notification: Pick<NotificationRow, 'id'>;
  deliveries: NotificationDeliveryRow[];
}

export interface CreateTemplateRecordInput {
  orgId?: string | null;
  templateCode: string;
  titleTemplate: string;
  messageTemplate: string;
  channel: NotificationChannel;
}

export interface UpdateTemplateRecordInput {
  titleTemplate?: string;
  messageTemplate?: string;
  status?: NotificationTemplateStatus;
}

export interface VerificationCodeRow {
  id: string;
  user_id: string;
  channel: number;
  verification_type: number;
  encrypted_code: string;
  created_at: Date;
  expires_at: Date;
  verified_at: Date | null;
}

export interface CreateVerificationCodeInput {
  id?: string;
  userId: string;
  channel: NotificationChannel;
  verificationType: VerificationType;
  encryptedCode: string;
  expiresAt: Date;
}

export interface UserVerificationContext {
  userId: string;
  fullName: string;
  emailId: string | null;
  orgId: string | null;
  organisationName: string | null;
  roleName: string | null;
  enrollmentId: string | null;
}

@Injectable()
export class NotificationsRepository {
  async createNotificationWithDeliveries(
    input: CreateNotificationRecordInput,
  ): Promise<CreatedNotificationWithDeliveries> {
    return knexConnection.transaction(async (trx) => {
      const notificationId = randomUUID();
      await trx<NotificationRow>('notifications_table').insert({
        id: notificationId,
        org_id: input.orgId,
        recipient_user_id: input.recipientUserId,
        title: input.title ?? null,
        message: input.message,
        metadata: input.metadata ?? null,
        notification_type: input.notificationType,
        is_read: false,
        read_at: null,
      });

      const deliveryRows = input.deliveries.map((delivery) => ({
        id: randomUUID(),
        notification_id: notificationId,
        channel: delivery.channel,
        recipient_address: delivery.recipientAddress,
        status: NotificationDeliveryStatus.PENDING,
        provider_message_id: null,
        retry_count: 0,
        sent_at: null,
      }));

      const deliveries = await trx<NotificationDeliveryRow>('notification_deliveries_table')
        .insert(deliveryRows)
        .returning([
          'id',
          'notification_id',
          'channel',
          'recipient_address',
          'status',
          'provider_message_id',
          'retry_count',
          'sent_at',
          'created_at',
        ]);

      return { notification: { id: notificationId }, deliveries };
    });
  }

  async markDeliverySent(
    deliveryId: string,
    providerMessageId: string | null,
    retryCount: number,
    sentAt: Date,
  ): Promise<NotificationDeliveryRow | undefined> {
    const [updated] = await knexConnection<NotificationDeliveryRow>('notification_deliveries_table')
      .where({ id: deliveryId })
      .update({
        status: NotificationDeliveryStatus.SENT,
        provider_message_id: providerMessageId,
        retry_count: retryCount,
        sent_at: sentAt,
      })
      .returning([
        'id',
        'notification_id',
        'channel',
        'recipient_address',
        'status',
        'provider_message_id',
        'retry_count',
        'sent_at',
        'created_at',
      ]);

    return updated;
  }

  async markDeliveryFailed(
    deliveryId: string,
    retryCount: number,
  ): Promise<NotificationDeliveryRow | undefined> {
    const [updated] = await knexConnection<NotificationDeliveryRow>('notification_deliveries_table')
      .where({ id: deliveryId })
      .update({
        status: NotificationDeliveryStatus.FAILED,
        retry_count: retryCount,
      })
      .returning([
        'id',
        'notification_id',
        'channel',
        'recipient_address',
        'status',
        'provider_message_id',
        'retry_count',
        'sent_at',
        'created_at',
      ]);

    return updated;
  }

  private userNotificationsQuery(recipientUserId: string, orgId?: string | null, unreadOnly = false) {
    const query = knexConnection<NotificationRow>('notifications_table')
      .where({ recipient_user_id: recipientUserId })
      .whereExists((qb) => {
        qb.select(knexConnection.raw('1'))
          .from('notification_deliveries_table as nd')
          .whereRaw('nd.notification_id = notifications_table.id')
          .andWhere('nd.channel', NotificationChannel.IN_APP);
      });

    if (orgId) {
      query.andWhere({ org_id: orgId });
    }

    if (unreadOnly) {
      query.andWhere({ is_read: false });
    }

    return query;
  }

  async unreadCount(userId: string, orgId?: string | null): Promise<number> {
    const row = await this.userNotificationsQuery(userId, orgId, true).count({ count: '*' }).first();
    return Number(row?.count ?? 0);
  }

  async findUserNotifications(
    recipientUserId: string,
    orgId?: string | null,
    unreadOnly = false,
    limit?: number,
    offset?: number,
  ): Promise<NotificationRow[]> {
    const query = this.userNotificationsQuery(recipientUserId, orgId, unreadOnly)
      .orderBy('created_at', 'desc').orderBy('id', 'desc');
    if (limit !== undefined) query.limit(limit);
    if (offset !== undefined) query.offset(offset);
    return query.select([
      'id',
      'org_id',
      'recipient_user_id',
      'title',
      'message',
      'metadata',
      'notification_type',
      'is_read',
      'read_at',
      'created_at',
    ]);
  }

  async markNotificationRead(
    notificationId: string,
    recipientUserId: string,
    orgId?: string | null,
  ): Promise<NotificationRow | undefined> {
    const [updated] = await knexConnection<NotificationRow>('notifications_table')
      .where({ id: notificationId, recipient_user_id: recipientUserId, ...(orgId ? { org_id: orgId } : {}) })
      .update({
        is_read: true,
        read_at: new Date(),
      })
      .returning([
        'id',
        'org_id',
        'recipient_user_id',
        'title',
        'message',
        'metadata',
        'notification_type',
        'is_read',
        'read_at',
        'created_at',
      ]);

    return updated;
  }

  async markAllNotificationsRead(
    recipientUserId: string,
    orgId?: string | null,
  ): Promise<number> {
    const query = knexConnection<NotificationRow>('notifications_table')
      .where({ recipient_user_id: recipientUserId, is_read: false });

    if (orgId) {
      query.andWhere({ org_id: orgId });
    }

    return query.update({
      is_read: true,
      read_at: new Date(),
    });
  }

  async findActiveTemplate(
    templateCode: string,
    channel: NotificationChannel,
    orgId?: string | null,
  ): Promise<NotificationTemplateRow | undefined> {
    const query = knexConnection<NotificationTemplateRow>('notification_templates_table')
      .where({
        template_code: templateCode,
        channel,
        status: NotificationTemplateStatus.ACTIVE,
      })
      .andWhere((qb) => {
        if (orgId) {
          qb.where({ org_id: orgId }).orWhereNull('org_id');
        } else {
          qb.whereNull('org_id');
        }
      })
      .orderByRaw('CASE WHEN org_id IS NOT NULL THEN 0 ELSE 1 END');

    return query.first([
      'id',
      'org_id',
      'template_code',
      'title_template',
      'message_template',
      'channel',
      'status',
      'created_at',
      'updated_at',
    ]);
  }

  async createTemplate(input: CreateTemplateRecordInput): Promise<NotificationTemplateRow> {
    const [created] = await knexConnection<NotificationTemplateRow>('notification_templates_table')
      .insert({
        id: randomUUID(),
        org_id: input.orgId ?? null,
        template_code: input.templateCode,
        title_template: input.titleTemplate,
        message_template: input.messageTemplate,
        channel: input.channel,
        status: NotificationTemplateStatus.ACTIVE,
      })
      .returning([
        'id',
        'org_id',
        'template_code',
        'title_template',
        'message_template',
        'channel',
        'status',
        'created_at',
        'updated_at',
      ]);

    return created;
  }

  async findAllTemplates(orgId?: string | null): Promise<NotificationTemplateRow[]> {
    const query = knexConnection<NotificationTemplateRow>('notification_templates_table')
      .whereNot({ status: NotificationTemplateStatus.DELETED })
      .orderBy('created_at', 'desc');

    if (orgId) {
      query.andWhere((qb) => {
        qb.where({ org_id: orgId }).orWhereNull('org_id');
      });
    }

    return query.select([
      'id',
      'org_id',
      'template_code',
      'title_template',
      'message_template',
      'channel',
      'status',
      'created_at',
      'updated_at',
    ]);
  }

  async findTemplateById(id: string): Promise<NotificationTemplateRow | undefined> {
    return knexConnection<NotificationTemplateRow>('notification_templates_table')
      .where({ id })
      .whereNot({ status: NotificationTemplateStatus.DELETED })
      .first([
        'id',
        'org_id',
        'template_code',
        'title_template',
        'message_template',
        'channel',
        'status',
        'created_at',
        'updated_at',
      ]);
  }

  async updateTemplate(
    id: string,
    updates: UpdateTemplateRecordInput,
  ): Promise<NotificationTemplateRow | undefined> {
    const [updated] = await knexConnection<NotificationTemplateRow>('notification_templates_table')
      .where({ id })
      .whereNot({ status: NotificationTemplateStatus.DELETED })
      .update({
        ...updates,
        updated_at: new Date(),
      })
      .returning([
        'id',
        'org_id',
        'template_code',
        'title_template',
        'message_template',
        'channel',
        'status',
        'created_at',
        'updated_at',
      ]);

    return updated;
  }

  async softDeleteTemplate(id: string): Promise<boolean> {
    const affected = await knexConnection<NotificationTemplateRow>('notification_templates_table')
      .where({ id })
      .whereNot({ status: NotificationTemplateStatus.DELETED })
      .update({
        status: NotificationTemplateStatus.DELETED,
        updated_at: new Date(),
      });

    return affected > 0;
  }

  async createVerificationCode(input: CreateVerificationCodeInput): Promise<VerificationCodeRow> {
    const [created] = await knexConnection<VerificationCodeRow>('verification_codes_table')
      .insert({
        id: input.id ?? randomUUID(),
        user_id: input.userId,
        channel: input.channel,
        verification_type: input.verificationType,
        encrypted_code: input.encryptedCode,
        expires_at: input.expiresAt,
        verified_at: null,
      })
      .returning([
        'id',
        'user_id',
        'channel',
        'verification_type',
        'encrypted_code',
        'created_at',
        'expires_at',
        'verified_at',
      ]);

    return created;
  }

  async findVerificationCodeById(id: string): Promise<VerificationCodeRow | undefined> {
    return knexConnection<VerificationCodeRow>('verification_codes_table')
      .where({ id })
      .first([
        'id',
        'user_id',
        'channel',
        'verification_type',
        'encrypted_code',
        'created_at',
        'expires_at',
        'verified_at',
      ]);
  }

  async findLatestPendingVerificationCode(
    userId: string,
    verificationType: VerificationType,
    channel: NotificationChannel,
  ): Promise<VerificationCodeRow | undefined> {
    return knexConnection<VerificationCodeRow>('verification_codes_table')
      .where({
        user_id: userId,
        verification_type: verificationType,
        channel,
      })
      .whereNull('verified_at')
      .andWhere('expires_at', '>', knexConnection.fn.now())
      .orderBy('created_at', 'desc')
      .first([
        'id',
        'user_id',
        'channel',
        'verification_type',
        'encrypted_code',
        'created_at',
        'expires_at',
        'verified_at',
      ]);
  }

  async markVerificationCodeAndEmailVerified(
    verificationCodeId: string,
    userId: string,
  ): Promise<void> {
    await knexConnection.transaction(async (trx) => {
      await trx('verification_codes_table')
        .where({ id: verificationCodeId })
        .update({ verified_at: trx.fn.now() });

      await trx('users_table')
        .where({ id: userId })
        .update({ email_verified: true, updated_at: trx.fn.now() });
    });
  }

  async updateUserPasswordHash(userId: string, passwordHash: string): Promise<boolean> {
    const affected = await knexConnection('users_table')
      .where({ id: userId })
      .update({
        password_hash: passwordHash,
        updated_at: knexConnection.fn.now(),
      });
    return affected > 0;
  }

  async findUserByEmailForPasswordReset(email: string): Promise<{
    userId: string;
    fullName: string;
    emailId: string;
    orgId: string | null;
  } | undefined> {
    const user = await knexConnection('users_table')
      .whereRaw('lower(email_id) = lower(?)', [email.trim()])
      .first<{
        id: string;
        first_name: string;
        middle_name: string | null;
        last_name: string;
        email_id: string | null;
        org_id: string | null;
      }>('id', 'first_name', 'middle_name', 'last_name', 'email_id', 'org_id');

    if (!user || !user.email_id) {
      return undefined;
    }

    const fullName = [user.first_name, user.middle_name, user.last_name]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(' ');

    return {
      userId: user.id,
      fullName: fullName || 'User',
      emailId: user.email_id,
      orgId: user.org_id,
    };
  }

  async resetUserPasswordWithVerification(
    verificationCodeId: string,
    userId: string,
    passwordHash: string,
  ): Promise<boolean> {
    return knexConnection.transaction(async (trx) => {
      const verifiedCount = await trx('verification_codes_table')
        .where({ id: verificationCodeId })
        .whereNull('verified_at')
        .update({ verified_at: trx.fn.now() });

      if (verifiedCount === 0) {
        return false;
      }

      const updatedUsers = await trx('users_table')
        .where({ id: userId })
        .update({
          password_hash: passwordHash,
          refresh_token_hash: null,
          updated_at: trx.fn.now(),
        });

      return updatedUsers > 0;
    });
  }

  async findUserVerificationContext(
    userId: string,
    orgId?: string | null,
  ): Promise<UserVerificationContext | undefined> {
    const user = await knexConnection('users_table')
      .where({ id: userId })
      .first<{
        id: string;
        first_name: string;
        middle_name: string | null;
        last_name: string;
        email_id: string | null;
        org_id: string | null;
      }>('id', 'first_name', 'middle_name', 'last_name', 'email_id', 'org_id');

    if (!user) {
      return undefined;
    }

    const resolvedOrgId = orgId ?? user.org_id;
    const [org, roleRow, studentRow] = await Promise.all([
      resolvedOrgId
        ? knexConnection('organisations').where({ id: resolvedOrgId }).first<{ name: string }>('name')
        : Promise.resolve(undefined),
      knexConnection('user_roles_table as ur')
        .join('roles_table as r', 'r.id', 'ur.role_id')
        .where('ur.user_id', userId)
        .andWhere('ur.is_active', true)
        .andWhere('ur.is_deleted', false)
        .first<{ role_name: string }>('r.role_name'),
      knexConnection('organisation_student_table')
        .where({ user_id: userId })
        .orderBy('created_at', 'desc')
        .first<{ enrollment_number: string | null }>('enrollment_number'),
    ]);

    const fullName = [user.first_name, user.middle_name, user.last_name]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(' ');

    return {
      userId: user.id,
      fullName,
      emailId: user.email_id,
      orgId: resolvedOrgId,
      organisationName: org?.name ?? null,
      roleName: roleRow?.role_name ?? null,
      enrollmentId: studentRow?.enrollment_number ?? null,
    };
  }

  async upsertFcmToken(
    userId: string,
    token: string,
    deviceType?: string | null,
  ): Promise<UserFcmTokenRow> {
    const normalizedToken = token.trim();
    const [upserted] = await knexConnection<UserFcmTokenRow>('user_fcm_tokens_table')
      .insert({
        id: randomUUID(),
        user_id: userId,
        token: normalizedToken,
        device_type: deviceType ?? null,
        is_active: true,
      })
      .onConflict('token')
      .merge({
        user_id: userId,
        device_type: deviceType ?? null,
        is_active: true,
        updated_at: knexConnection.fn.now(),
      })
      .returning([
        'id',
        'user_id',
        'token',
        'device_type',
        'is_active',
        'created_at',
        'updated_at',
      ]);

    return upserted;
  }

  async findActiveFcmTokensByUserIds(userIds: string[]): Promise<Map<string, string[]>> {
    const tokenMap = new Map<string, string[]>();
    if (!userIds.length) {
      return tokenMap;
    }

    const rows = await knexConnection<UserFcmTokenRow>('user_fcm_tokens_table')
      .whereIn('user_id', userIds)
      .andWhere({ is_active: true })
      .select('user_id', 'token');

    for (const row of rows) {
      const list = tokenMap.get(row.user_id) ?? [];
      list.push(row.token);
      tokenMap.set(row.user_id, list);
    }

    return tokenMap;
  }

  async removeFcmToken(userId: string, token: string): Promise<void> {
    await knexConnection('user_fcm_tokens_table')
      .where({ user_id: userId, token })
      .update({ is_active: false, updated_at: knexConnection.fn.now() });
  }

  async deactivateFcmTokens(tokens: string[]): Promise<void> {
    const uniqueTokens = Array.from(new Set(tokens.map((t) => t.trim()).filter(Boolean)));
    if (!uniqueTokens.length) {
      return;
    }

    await knexConnection('user_fcm_tokens_table')
      .whereIn('token', uniqueTokens)
      .update({
        is_active: false,
        updated_at: knexConnection.fn.now(),
      });
  }

  async resolveAudienceUserIds(
    orgId: string,
    audience: InAppNotificationAudience,
  ): Promise<string[]> {
    const activeSession = await knexConnection('academic_sessions_table')
      .where({ org_id: orgId, status: 1 })
      .orderBy('start_date', 'desc')
      .first<{ id: string }>('id');

    if (!activeSession) {
      return [];
    }

    const query = knexConnection('organisation_student_table as student')
      .where({
        'student.org_id': orgId,
        'student.academic_session_id': activeSession.id,
        'student.status': 1,
      });

    switch (audience.type) {
      case 'SECTION':
        query.andWhere('student.section_id', audience.sectionId);
        break;
      case 'BATCH':
        query.andWhere('student.batch_id', audience.batchId);
        break;
      case 'CLASS':
        query.andWhere({
          'student.branch_id': audience.branchId,
          'student.class_id': audience.classId,
        });
        break;
      case 'CLASS_SUBJECT':
        query.andWhere({
          'student.branch_id': audience.branchId,
          'student.class_id': audience.classId,
        });
        if (audience.subjectId) {
          const subjectId = audience.subjectId;
          query.andWhere((qb) => {
            qb.whereIn(
              'student.section_id',
              knexConnection('section_subjects_table')
                .where({
                  subject_id: subjectId,
                  academic_session_id: activeSession.id,
                })
                .select('section_id'),
            ).orWhereIn(
              'student.batch_id',
              knexConnection('batch_subjects_table')
                .where({
                  subject_id: subjectId,
                  academic_session_id: activeSession.id,
                })
                .select('batch_id'),
            );
          });
        } else {
          query.andWhere((qb) => {
            qb.whereNotNull('student.section_id').orWhereNotNull('student.batch_id');
          });
        }
        break;
    }

    const rows = await query.distinct<{ user_id: string }[]>('student.user_id');
    return rows.map((row) => row.user_id).filter(Boolean);
  }
}
