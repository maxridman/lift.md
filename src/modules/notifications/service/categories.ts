import type { PermissionCode } from "@/platform/actor";

import type { NoticeCategory } from "../db/schema";
import { NOTIFICATION_PERMISSIONS, type NotificationTemplate } from "./inbox";

/**
 * Which kind of notice each bell template is (ADR-097), for the person's
 * Profile settings. Every template has one: a new template without one does
 * not compile.
 */
export const TEMPLATE_CATEGORY: Record<NotificationTemplate, NoticeCategory> = {
  "tasks.task.assigned": "tasks",
  "tasks.task.done": "tasks",
  "tasks.task.reassigned": "tasks",
  "tasks.task.reminder": "tasks",
  "tasks.meeting.invited": "tasks",
  "tasks.meeting.changed": "tasks",
  "tasks.meeting.cancelled": "tasks",
  "tasks.meeting.reminder": "tasks",
  "tasks.meeting.answered": "tasks",
  "news.important.published": "news",
  "news.post.proposed": "news",
  "news.post.decided": "news",
  "suggestions.request.new": "suggestions",
  "suggestions.request.reply": "suggestions",
  "suggestions.request.comment": "suggestions",
  "suggestions.request.status": "suggestions",
  "projects.task.assigned": "tasks",
  "projects.task.department": "tasks",
  "procurement.request.created": "procurement",
  "procurement.goods.partial": "procurement",
  "procurement.goods.received": "procurement",
  "tenders.suggestions.new": "tenders",
  "tenders.deadline.soon": "tenders",
  "tenders.tender.changed": "tenders",
  "sales.spec.received": "sales",
  "sales.offer.submitted": "sales",
  "sales.offer.decided": "sales",
  "sales.offer.no_project": "sales",
  "sales.milestone.due": "sales",
  "billing.statements.stale": "billing",
  "billing.efactura.problem": "billing",
  "billing.act_edits.sent": "billing",
  "billing.act_edits.decided": "billing",
  "billing.email.failed": "billing",
  "mail.send.failed": "mail",
  "mail.thread.assigned": "mail",
  "mail.thread.answered": "mail",
  "mail.inbox.received": "mail",
  "files.link.downloaded": "files",
  "files.link.locked": "files",
  "telegram.chat.pending": "field",
  "telegram.visit.auto_closed": "field",
  "servicing.ups.due": "field",
  "printing.job.failed": "field",
  "billing.payments.mismatch": "technical",
  "reporting.refresh.failed": "technical",
  "documents.file.infected": "technical",
  "platform.outbox.gave_up": "technical",
  "backups.dump.downloaded": "technical",
  "assistant.budget.warning": "technical",
  "assistant.budget.reached": "technical",
  "assistant.search_budget.warning": "technical",
  "assistant.search_budget.reached": "technical",
  "secretary.budget.warning": "technical",
  "secretary.budget.reached": "technical",
};

/**
 * The permissions that can bring a kind of notice: a person sees the kind in
 * Profile if they hold one. A function, not a constant, because inbox.ts
 * imports this file (no work at import time across the cycle).
 */
export function categoryPermissions(category: NoticeCategory): PermissionCode[] {
  const templates = Object.keys(TEMPLATE_CATEGORY) as NotificationTemplate[];
  return [
    ...new Set(
      templates
        .filter((tpl) => TEMPLATE_CATEGORY[tpl] === category)
        .map((tpl) => NOTIFICATION_PERMISSIONS[tpl]),
    ),
  ];
}

export function categoryOf(template: string): NoticeCategory | undefined {
  return Object.hasOwn(TEMPLATE_CATEGORY, template)
    ? TEMPLATE_CATEGORY[template as NotificationTemplate]
    : undefined;
}
