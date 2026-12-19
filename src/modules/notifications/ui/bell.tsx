"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { formatMonth, type UiLocale } from "@/platform/dates";
import { DateText, type NotificationItem as BellItem } from "@/ui";

import type { NotificationItem } from "../service/inbox";

/*
 * The bell's data for the app frame (docs/FRONTEND-ARCHITECTURE.md): turns
 * stored notifications into translated rows with a link.
 */
export { markNotificationsReadAction } from "../actions";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useBellItems(items: readonly NotificationItem[]): BellItem[] {
  const t = useTranslations("notifications.templates");
  const locale = useLocale() as UiLocale;
  return useMemo(
    () =>
      items.map((n) => {
        const time = <DateText value={n.createdAt} format="relative" />;
        const base = { id: n.id, time, unread: !n.read };
        if (n.template === "billing.statements.stale") {
          const month = String(n.data.month ?? "");
          const valid = MONTH.test(month);
          return {
            ...base,
            title: t("billingStatementsStale.title"),
            body: t("billingStatementsStale.body", {
              count: Number(n.data.count ?? 0),
              month: valid ? formatMonth(month, locale) : "",
            }),
            href: valid ? `/billing/periods/${month}` : undefined,
          };
        }
        if (n.template === "billing.efactura.problem") {
          const month = String(n.data.month ?? "");
          const valid = MONTH.test(month);
          return {
            ...base,
            title: t("billingEfacturaProblem.title"),
            body: t("billingEfacturaProblem.body", {
              count: Number(n.data.count ?? 0),
              month: valid ? formatMonth(month, locale) : "",
            }),
            href: valid ? `/billing/periods/${month}` : undefined,
          };
        }
        if (n.template === "billing.payments.mismatch") {
          return {
            ...base,
            title: t("billingPaymentsMismatch.title"),
            body: t("billingPaymentsMismatch.body", { count: Number(n.data.count ?? 0) }),
          };
        }
        if (
          n.template === "tasks.task.assigned" ||
          n.template === "tasks.task.done" ||
          n.template === "tasks.task.reminder" ||
          n.template === "tasks.task.reassigned"
        ) {
          const taskId = String(n.data.taskId ?? "");
          const key =
            n.template === "tasks.task.assigned"
              ? "generalTaskAssigned"
              : n.template === "tasks.task.done"
                ? "generalTaskDone"
                : n.template === "tasks.task.reassigned"
                  ? "generalTaskReassigned"
                  : "generalTaskReminder";
          return {
            ...base,
            title: t(`${key}.title`),
            body: t(`${key}.body`, { title: String(n.data.title ?? "") }),
            href: UUID.test(taskId) ? `/tasks?task=${taskId}` : undefined,
          };
        }
        if (n.template === "projects.task.assigned" || n.template === "projects.task.department") {
          const projectId = String(n.data.projectId ?? "");
          const taskId = String(n.data.taskId ?? "");
          const key = n.template === "projects.task.assigned" ? "taskAssigned" : "taskDepartment";
          return {
            ...base,
            title: t(`${key}.title`),
            body: t(`${key}.body`, {
              number: String(n.data.number ?? ""),
              title: String(n.data.title ?? ""),
            }),
            href:
              UUID.test(projectId) && UUID.test(taskId)
                ? `/projects/${projectId}?task=${taskId}`
                : undefined,
          };
        }
        if (
          n.template === "procurement.request.created" ||
          n.template === "procurement.goods.partial" ||
          n.template === "procurement.goods.received"
        ) {
          const requestId = String(n.data.requestId ?? "");
          const key =
            n.template === "procurement.request.created"
              ? "requestCreated"
              : n.template === "procurement.goods.partial"
                ? "goodsPartial"
                : "goodsReceived";
          return {
            ...base,
            title: t(`${key}.title`),
            body: t(`${key}.body`, { number: String(n.data.number ?? "") }),
            href: UUID.test(requestId) ? `/procurement/requests/${requestId}` : undefined,
          };
        }
        if (n.template === "backups.dump.downloaded") {
          return {
            ...base,
            title: t("backupDownloaded.title"),
            body: t("backupDownloaded.body", { date: String(n.data.date ?? "") }),
            href: "/admin/backups",
          };
        }
        if (n.template === "tenders.suggestions.new") {
          return {
            ...base,
            title: t("tenderSuggestions.title"),
            body: t("tenderSuggestions.body", { count: Number(n.data.count ?? 0) }),
            href: "/procurement/tenders",
          };
        }
        if (n.template === "tenders.deadline.soon" || n.template === "tenders.tender.changed") {
          const tenderId = String(n.data.tenderId ?? "");
          const key = n.template === "tenders.deadline.soon" ? "tenderDeadline" : "tenderChanged";
          return {
            ...base,
            title: t(`${key}.title`),
            body: t(`${key}.body`, {
              title: String(n.data.title ?? ""),
              days: Number(n.data.days ?? 0),
            }),
            href: UUID.test(tenderId) ? `/procurement/tenders/${tenderId}` : undefined,
          };
        }
        if (n.template === "printing.job.failed") {
          return {
            ...base,
            title: t("printFailed.title"),
            body: t("printFailed.body", {
              labels: Number(n.data.labels ?? 0),
              reason: String(n.data.reason ?? "unknown"),
            }),
          };
        }
        if (n.template === "sales.spec.received") {
          const opportunityId = String(n.data.opportunityId ?? "");
          return {
            ...base,
            title: t("specReceived.title"),
            body: t("specReceived.body", { number: String(n.data.number ?? "") }),
            href: UUID.test(opportunityId) ? `/sales/opportunities/${opportunityId}` : undefined,
          };
        }
        if (n.template === "sales.offer.submitted" || n.template === "sales.offer.decided") {
          const opportunityId = String(n.data.opportunityId ?? "");
          const key =
            n.template === "sales.offer.submitted"
              ? "offerSubmitted"
              : n.data.decision === "approved"
                ? "offerApproved"
                : "offerReturned";
          return {
            ...base,
            title: t(`${key}.title`),
            body: t(`${key}.body`, { number: String(n.data.number ?? "") }),
            href: UUID.test(opportunityId) ? `/sales/opportunities/${opportunityId}` : undefined,
          };
        }
        if (n.template === "sales.offer.no_project") {
          const opportunityId = String(n.data.opportunityId ?? "");
          return {
            ...base,
            title: t("offerNoProject.title"),
            body: t("offerNoProject.body", { number: String(n.data.number ?? "") }),
            href: UUID.test(opportunityId) ? `/sales/opportunities/${opportunityId}` : undefined,
          };
        }
        if (n.template === "sales.milestone.due") {
          return {
            ...base,
            title: t("milestoneDue.title"),
            body: t("milestoneDue.body", { count: Number(n.data.count ?? 0) }),
            href: "/billing/milestones",
          };
        }
        if (n.template === "billing.email.failed") {
          const statementId = String(n.data.statementId ?? "");
          return {
            ...base,
            title: t("billingEmailFailed.title"),
            body: t("billingEmailFailed.body", { reference: String(n.data.reference ?? "") }),
            href: UUID.test(statementId) ? `/billing/statements/${statementId}` : undefined,
          };
        }
        if (n.template === "reporting.refresh.failed") {
          return {
            ...base,
            title: t("reportingRefreshFailed.title"),
            body: t("reportingRefreshFailed.body", { code: String(n.data.errorCode ?? "") }),
            href: "/overview",
          };
        }
        if (n.template === "documents.file.infected") {
          return {
            ...base,
            title: t("fileInfected.title"),
            body: t("fileInfected.body", {
              module: String(n.data.ownerModule ?? ""),
              signature: String(n.data.signature ?? ""),
            }),
          };
        }
        if (n.template === "telegram.chat.pending") {
          return {
            ...base,
            title: t("telegramChatPending.title"),
            body: t("telegramChatPending.body", { title: String(n.data.title ?? "") }),
            href: "/admin/telegram",
          };
        }
        if (n.template === "telegram.visit.auto_closed") {
          return {
            ...base,
            title: t("telegramVisitAutoClosed.title"),
            body: t("telegramVisitAutoClosed.body", { lift: String(n.data.lift ?? "") }),
            href: "/servicing/queries",
          };
        }
        if (n.template === "platform.outbox.gave_up") {
          return {
            ...base,
            title: t("outboxGaveUp.title"),
            body: t("outboxGaveUp.body", { eventType: String(n.data.eventType ?? "") }),
          };
        }
        return { ...base, title: t("unknown") };
      }),
    [items, t, locale],
  );
}
