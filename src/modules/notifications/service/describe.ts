import { formatDateTime, formatMonth, type UiLocale } from "@/platform/dates";

import type { NotificationTemplate } from "./inbox";

/**
 * What a bell notice says and where it leads (ADR-097): one pure mapping
 * used by the bell in the app frame and by the Telegram bot in the worker,
 * so the two always say the same thing. `t` is a translator for
 * `notifications.templates`; `href` is an app path without the locale.
 */
export type NoticeTranslate = (key: string, values?: Record<string, string | number>) => string;

export interface NoticeText {
  title: string;
  body?: string;
  href?: string;
}

type Data = Readonly<Record<string, unknown>>;
type Describe = (data: Data, t: NoticeTranslate, locale: UiLocale) => NoticeText;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const num = (v: unknown): number => Number(v ?? 0) || 0;
const id = (v: unknown): string | undefined => (UUID.test(str(v)) ? str(v) : undefined);

/** A conversation's page, or Mail when the notice names none. */
function mailThreadHref(data: Record<string, unknown>): string {
  const threadId = id(data.threadId);
  return threadId ? `/mail/threads/${threadId}` : "/mail";
}

function monthly(key: string): Describe {
  return (data, t, locale) => {
    const month = str(data.month);
    const valid = MONTH.test(month);
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, {
        count: num(data.count),
        month: valid ? formatMonth(month, locale) : "",
      }),
      href: valid ? `/billing/periods/${month}` : undefined,
    };
  };
}

/** A meeting notice opens the meeting on the Tasks calendar, on its day (ADR-099). */
function meeting(key: string): Describe {
  return (data, t) => {
    const meetingId = id(data.meetingId);
    const startsAt = new Date(str(data.startsAt));
    const valid = !Number.isNaN(startsAt.getTime());
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, {
        title: str(data.title),
        when: valid ? formatDateTime(startsAt) : "",
        name: str(data.name),
        answer: t(
          `meetingAnswers.${["going", "not_going", "maybe"].includes(str(data.answer)) ? str(data.answer) : "going"}`,
        ),
      }),
      href: meetingId ? `/tasks?view=calendar&meeting=${meetingId}` : undefined,
    };
  };
}

function generalTask(key: string): Describe {
  return (data, t) => {
    const taskId = id(data.taskId);
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, { title: str(data.title) }),
      href: taskId ? `/tasks?task=${taskId}` : undefined,
    };
  };
}

function newsPost(key: string): Describe {
  return (data, t) => {
    const postId = id(data.postId);
    return {
      title: t(`${key}.title`),
      // The outcome is an ICU select in the message.
      body: t(`${key}.body`, { title: str(data.title), outcome: str(data.outcome) || "other" }),
      href: postId ? `/news/${postId}` : undefined,
    };
  };
}

function suggestion(key: string): Describe {
  return (data, t) => {
    const requestId = id(data.requestId);
    return {
      title: t(`${key}.title`, { number: num(data.number) }),
      // The status is an ICU select in the message, so an unknown one shows nothing.
      body: t(`${key}.body`, { title: str(data.title), status: str(data.status) || "other" }),
      href: requestId ? `/suggestions/${requestId}` : undefined,
    };
  };
}

function projectTask(key: string): Describe {
  return (data, t) => {
    const projectId = id(data.projectId);
    const taskId = id(data.taskId);
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, { number: str(data.number), title: str(data.title) }),
      href: projectId && taskId ? `/projects/${projectId}?task=${taskId}` : undefined,
    };
  };
}

function request(key: string): Describe {
  return (data, t) => {
    const requestId = id(data.requestId);
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, { number: str(data.number) }),
      href: requestId ? `/procurement/requests/${requestId}` : undefined,
    };
  };
}

function tender(key: string): Describe {
  return (data, t) => {
    const tenderId = id(data.tenderId);
    return {
      title: t(`${key}.title`),
      body: t(`${key}.body`, { title: str(data.title), days: num(data.days) }),
      href: tenderId ? `/procurement/tenders/${tenderId}` : undefined,
    };
  };
}

function opportunity(key: (data: Data) => string): Describe {
  return (data, t) => {
    const opportunityId = id(data.opportunityId);
    const k = key(data);
    return {
      title: t(`${k}.title`),
      body: t(`${k}.body`, { number: str(data.number) }),
      href: opportunityId ? `/sales/opportunities/${opportunityId}` : undefined,
    };
  };
}

function counted(key: string, href?: string): Describe {
  return (data, t) => ({
    title: t(`${key}.title`),
    body: t(`${key}.body`, { count: num(data.count) }),
    href,
  });
}

function assistantBudget(key: string, href = "/admin/assistant"): Describe {
  return (data, t) => ({
    title: t(`${key}.title`),
    body: t(`${key}.body`, { budget: num(data.budget) }),
    href,
  });
}

/** Every template has an entry: a new template without one does not compile. */
const DESCRIBE: Record<NotificationTemplate, Describe> = {
  "billing.statements.stale": monthly("billingStatementsStale"),
  "billing.act_edits.sent": (data, t, locale) => ({
    ...monthly("billingActEditsSent")(data, t, locale),
    href: "/servicing/act-edits",
  }),
  "billing.act_edits.decided": (data, t, locale) => {
    const month = str(data.month);
    const valid = MONTH.test(month);
    return {
      title: t("billingActEditsDecided.title"),
      body: t("billingActEditsDecided.body", {
        approved: num(data.approved),
        returned: num(data.returned),
        month: valid ? formatMonth(month, locale) : "",
      }),
      href: valid ? `/billing/acts?month=${month}` : "/billing/acts",
    };
  },
  "billing.efactura.problem": monthly("billingEfacturaProblem"),
  "billing.payments.mismatch": counted("billingPaymentsMismatch"),
  "projects.task.assigned": projectTask("taskAssigned"),
  "projects.task.department": projectTask("taskDepartment"),
  "procurement.request.created": request("requestCreated"),
  "procurement.goods.partial": request("goodsPartial"),
  "procurement.goods.received": request("goodsReceived"),
  "tenders.suggestions.new": counted("tenderSuggestions", "/procurement/tenders"),
  "backups.dump.downloaded": (data, t) => {
    const date = str(data.date);
    return {
      title: t("backupDownloaded.title"),
      body: t("backupDownloaded.body", { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "" }),
      // Who downloaded it is in the audit log (Max 2026-12-19: "Где находится аудит?").
      href: "/admin/audit?f.module=backups",
    };
  },
  "tenders.deadline.soon": tender("tenderDeadline"),
  "tenders.tender.changed": tender("tenderChanged"),
  "tasks.task.assigned": generalTask("generalTaskAssigned"),
  "news.important.published": newsPost("newsImportant"),
  "news.post.proposed": newsPost("newsProposed"),
  "news.post.decided": newsPost("newsDecided"),
  "assistant.budget.warning": assistantBudget("assistantBudgetWarning"),
  "assistant.budget.reached": assistantBudget("assistantBudgetReached"),
  "assistant.search_budget.warning": assistantBudget("searchBudgetWarning"),
  "assistant.search_budget.reached": assistantBudget("searchBudgetReached"),
  "secretary.budget.warning": assistantBudget("secretaryBudgetWarning", "/admin/secretary"),
  "secretary.budget.reached": assistantBudget("secretaryBudgetReached", "/admin/secretary"),
  "suggestions.request.new": suggestion("suggestionNew"),
  "suggestions.request.reply": suggestion("suggestionReply"),
  "suggestions.request.comment": suggestion("suggestionComment"),
  "suggestions.request.status": suggestion("suggestionStatusChanged"),
  "tasks.task.done": generalTask("generalTaskDone"),
  "tasks.task.reassigned": generalTask("generalTaskReassigned"),
  "tasks.task.reminder": generalTask("generalTaskReminder"),
  "tasks.meeting.invited": meeting("meetingInvited"),
  "tasks.meeting.changed": meeting("meetingChanged"),
  "tasks.meeting.cancelled": meeting("meetingCancelled"),
  "tasks.meeting.reminder": meeting("meetingReminder"),
  "tasks.meeting.answered": meeting("meetingAnswered"),
  "printing.job.failed": (data, t) => ({
    title: t("printFailed.title"),
    body: t("printFailed.body", {
      labels: num(data.labels),
      reason: str(data.reason) || "unknown",
    }),
  }),
  "sales.spec.received": opportunity(() => "specReceived"),
  "sales.offer.submitted": opportunity(() => "offerSubmitted"),
  "sales.offer.decided": opportunity((d) =>
    d.decision === "approved" ? "offerApproved" : "offerReturned",
  ),
  "sales.offer.no_project": opportunity(() => "offerNoProject"),
  "sales.milestone.due": counted("milestoneDue", "/billing/milestones"),
  "billing.email.failed": (data, t) => {
    const statementId = id(data.statementId);
    return {
      title: t("billingEmailFailed.title"),
      body: t("billingEmailFailed.body", { reference: str(data.reference) }),
      href: statementId ? `/billing/statements/${statementId}` : undefined,
    };
  },
  "mail.send.failed": (data, t) => {
    const threadId = id(data.threadId);
    const mailboxId = id(data.mailboxId);
    return {
      title: t("mailSendFailed.title"),
      body: t("mailSendFailed.body"),
      href: threadId ? mailThreadHref(data) : mailboxId ? `/mail?mailbox=${mailboxId}` : "/mail",
    };
  },
  "mail.thread.assigned": (data, t) => ({
    title: t("mailThreadAssigned.title"),
    body: t("mailThreadAssigned.body"),
    href: mailThreadHref(data),
  }),
  "mail.thread.answered": (data, t) => ({
    title: t("mailThreadAnswered.title"),
    body: t("mailThreadAnswered.body"),
    href: mailThreadHref(data),
  }),
  "mail.inbox.received": (data, t) => {
    const mailboxId = id(data.mailboxId);
    return {
      title: t("mailInboxReceived.title"),
      body: t("mailInboxReceived.body", { count: num(data.count) }),
      href: mailboxId ? `/mail?mailbox=${mailboxId}` : "/mail",
    };
  },
  "files.link.downloaded": (data, t) => ({
    title: t("filesLinkDownloaded.title"),
    body: t("filesLinkDownloaded.body", { recipient: str(data.recipient) }),
    href: "/files/links",
  }),
  "files.link.locked": (data, t) => ({
    title: t("filesLinkLocked.title"),
    body: t("filesLinkLocked.body", { recipient: str(data.recipient) }),
    href: "/files/links",
  }),
  "reporting.refresh.failed": (data, t) => ({
    title: t("reportingRefreshFailed.title"),
    body: t("reportingRefreshFailed.body", { code: str(data.errorCode) }),
    href: "/overview",
  }),
  "documents.file.infected": (data, t) => ({
    title: t("fileInfected.title"),
    body: t("fileInfected.body", {
      module: str(data.ownerModule),
      signature: str(data.signature),
    }),
  }),
  "telegram.chat.pending": (data, t) => ({
    title: t("telegramChatPending.title"),
    body: t("telegramChatPending.body", { title: str(data.title) }),
    href: "/admin/telegram",
  }),
  "telegram.visit.auto_closed": (data, t) => ({
    title: t("telegramVisitAutoClosed.title"),
    body: t("telegramVisitAutoClosed.body", { lift: str(data.lift) }),
    href: "/servicing/queries",
  }),
  "servicing.ups.due": (data, t) => {
    const elevatorId = id(data.elevatorId);
    return {
      title: t("servicingUpsDue.title"),
      body: elevatorId
        ? t("servicingUpsDue.one", { lift: str(data.lift) })
        : t("servicingUpsDue.body", { count: num(data.count) }),
      href: elevatorId ? `/m/elevators/${elevatorId}` : "/register/elevators?f.ups=due",
    };
  },
  "platform.outbox.gave_up": (data, t) => ({
    title: t("outboxGaveUp.title"),
    body: t("outboxGaveUp.body", { eventType: str(data.eventType) }),
  }),
};

export function describeNotice(
  template: string,
  data: Data,
  t: NoticeTranslate,
  locale: UiLocale,
): NoticeText {
  const describe = Object.hasOwn(DESCRIBE, template)
    ? DESCRIBE[template as NotificationTemplate]
    : undefined;
  return describe ? describe(data, t, locale) : { title: t("unknown") };
}
