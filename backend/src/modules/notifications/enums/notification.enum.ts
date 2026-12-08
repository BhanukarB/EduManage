export enum NotificationChannel {
  EMAIL = 1,
  SMS = 2,
  WHATSAPP = 3,
  PUSH = 4,
  IN_APP = 5,
}

export enum NotificationDeliveryStatus {
  PENDING = 0,
  SENT = 1,
  FAILED = 2,
}

export enum NotificationRecordType {
  GENERAL = 1,
  SYSTEM = 2,
  ACADEMIC = 3,
  ALERT = 4,
}

export enum NotificationTemplateStatus {
  INACTIVE = 0,
  ACTIVE = 1,
  DELETED = 2,
}

export enum VerificationType {
  EMAIL_VERIFICATION = 1,
  PHONE_VERIFICATION = 2,
  PASSWORD_UPDATE = 3,
}

export enum NotificationEventCode {
  GENERAL = 'GENERAL',
  STUDY_MATERIAL_UPLOADED = 'STUDY_MATERIAL_UPLOADED',
  PRACTICE_SET_SHARED = 'PRACTICE_SET_SHARED',
}



