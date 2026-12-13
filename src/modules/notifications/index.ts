export type { MailAttachment, MailMessage, Mailer } from "./ports";
export {
  type DocumentDelivery,
  type DocumentEmailRequest,
  type DocumentLocale,
  DOCUMENT_TEMPLATES,
  type DocumentTemplate,
  listDocumentDeliveries,
  MAX_ATTACHMENT_BYTES,
  renderDocumentEmail,
  requestDocumentEmail,
} from "./service/documents";
export {
  type AuthEmailRequest,
  deliver,
  DELIVER_SUBSCRIBER,
  type DeliverJob,
  type DeliverOutcome,
  DELIVERY_MAX_AGE_HOURS,
  DELIVERY_REQUESTED,
  expireStaleDeliveries,
  requestAuthEmail,
} from "./service/delivery";
export { AUTH_TEMPLATES, type AuthTemplate, renderAuthEmail } from "./service/render";
export {
  listMyNotifications,
  markNotificationsRead,
  markNotificationsReadSchema,
  NOTIFICATION_TEMPLATES,
  type NotificationItem,
  type NotificationTemplate,
  notifyPermissionHolders,
  notifyUsers,
} from "./service/inbox";
