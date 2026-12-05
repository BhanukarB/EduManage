import {
  NotificationTemplateContent,
  NotificationTemplateData,
  RenderedNotificationContent,
} from '../interfaces/notification.interface';

export function interpolateTemplate(
  template: string,
  data?: NotificationTemplateData,
): string {
  if (!data) {
    return template;
  }
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    const value = data[key];
    return value !== undefined && value !== null ? String(value) : '';
  });
}

export function renderNotificationTemplateContent(
  template: NotificationTemplateContent,
  data?: NotificationTemplateData,
): RenderedNotificationContent {
  return {
    title: interpolateTemplate(template.titleTemplate, data),
    message: interpolateTemplate(template.messageTemplate, data),
  };
}
