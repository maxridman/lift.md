import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "../../../../messages/en.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };
import { NOTICE_CATEGORIES } from "../db/schema";
import { categoryOf, categoryPermissions, TEMPLATE_CATEGORY } from "./categories";
import { describeNotice, type NoticeTranslate } from "./describe";
import { NOTIFICATION_PERMISSIONS, NOTIFICATION_TEMPLATES } from "./inbox";

const t = (messages: typeof en, locale: "en" | "ru") =>
  createTranslator({
    locale,
    messages,
    namespace: "notifications.templates",
  }) as unknown as NoticeTranslate;
const EN = t(en, "en");
const ID = "0190a3c2-7c1d-7f00-8000-000000000001";
const ID2 = "0190a3c2-7c1d-7f00-8000-000000000002";

/** Sample data for every template, as its sender writes it. */
const SAMPLE: Record<string, Record<string, string | number>> = {
  "billing.act_edits.sent": { month: "2026-12", count: 3 },
  "billing.act_edits.decided": { month: "2026-12", approved: 2, returned: 1 },
  "billing.statements.stale": { month: "2026-11", count: 3 },
  "billing.efactura.problem": { month: "2026-11", count: 2 },
  "billing.payments.mismatch": { count: 1 },
  "backups.dump.downloaded": { date: "2026-12-19" },
  "projects.task.assigned": {
    projectId: ID,
    taskId: ID2,
    number: "PRJ-0012",
    title: "Order rails",
  },
  "projects.task.department": {
    projectId: ID,
    taskId: ID2,
    number: "PRJ-0012",
    title: "Order rails",
  },
  "procurement.request.created": { requestId: ID, number: "CA-0042" },
  "procurement.goods.partial": { requestId: ID, number: "CA-0042" },
  "procurement.goods.received": { requestId: ID, number: "CA-0042" },
  "tenders.suggestions.new": { count: 4 },
  "tenders.deadline.soon": { tenderId: ID, title: "Ascensoare Primăria", days: 3 },
  "tenders.tender.changed": { tenderId: ID, title: "Ascensoare Primăria" },
  "news.important.published": { postId: ID, title: "Office closed on 1 January" },
  "news.post.proposed": { postId: ID, title: "Office closed on 1 January" },
  "news.post.decided": { postId: ID, title: "Office closed on 1 January", outcome: "declined" },
  "assistant.budget.warning": { month: "2026-12", budget: 50 },
  "assistant.budget.reached": { month: "2026-12", budget: 50 },
  "assistant.search_budget.warning": { month: "2026-12", budget: 30 },
  "assistant.search_budget.reached": { month: "2026-12", budget: 30 },
  "secretary.budget.warning": { month: "2026-12", budget: 50 },
  "secretary.budget.reached": { month: "2026-12", budget: 50 },
  "suggestions.request.new": { requestId: ID, number: 7, title: "Show the phone" },
  "suggestions.request.reply": { requestId: ID, number: 7, title: "Show the phone" },
  "suggestions.request.comment": { requestId: ID, number: 7, title: "Show the phone" },
  "suggestions.request.status": {
    requestId: ID,
    number: 7,
    title: "Show the phone",
    status: "planned",
  },
  "mail.send.failed": { mailboxId: ID, threadId: ID },
  "mail.thread.assigned": { threadId: ID },
  "mail.thread.answered": { threadId: ID },
  "files.link.downloaded": { recipient: "Notary" },
  "files.link.locked": { recipient: "Notary" },
  "mail.inbox.received": { mailboxId: ID, count: 3 },
  "tasks.task.assigned": { taskId: ID, title: "Check the door" },
  "tasks.task.done": { taskId: ID, title: "Check the door" },
  "tasks.task.reassigned": { taskId: ID, title: "Check the door" },
  "tasks.task.reminder": { taskId: ID, title: "Check the door" },
  "tasks.meeting.invited": {
    meetingId: ID,
    title: "Planning",
    startsAt: "2027-01-05T07:00:00.000Z",
  },
  "tasks.meeting.changed": {
    meetingId: ID,
    title: "Planning",
    startsAt: "2027-01-05T07:00:00.000Z",
  },
  "tasks.meeting.cancelled": {
    meetingId: ID,
    title: "Planning",
    startsAt: "2027-01-05T07:00:00.000Z",
  },
  "tasks.meeting.reminder": {
    meetingId: ID,
    title: "Planning",
    startsAt: "2027-01-05T07:00:00.000Z",
  },
  "tasks.meeting.answered": {
    meetingId: ID,
    title: "Planning",
    startsAt: "2027-01-05T07:00:00.000Z",
    name: "Ion Rusu",
    answer: "not_going",
  },
  "printing.job.failed": { jobId: ID, reason: "paper_out", labels: 12 },
  "sales.spec.received": { opportunityId: ID, number: "OP-0007" },
  "sales.offer.submitted": { opportunityId: ID, number: "OF-0007" },
  "sales.offer.decided": { opportunityId: ID, number: "OF-0007", decision: "approved" },
  "sales.offer.no_project": { opportunityId: ID, number: "OF-0007" },
  "sales.milestone.due": { count: 2 },
  "billing.email.failed": { reference: "SoW 11/2026", statementId: ID },
  "reporting.refresh.failed": { errorCode: "timeout" },
  "documents.file.infected": { ownerModule: "mail", signature: "Eicar-Test" },
  "telegram.chat.pending": { title: "Deservire" },
  "telegram.visit.auto_closed": { lift: "L-0042, str. Ismail 15" },
  "servicing.ups.due": { count: 3 },
  "platform.outbox.gave_up": { eventType: "billing.period.generate.v1" },
};

describe("describeNotice (ADR-097)", () => {
  it.each(NOTIFICATION_TEMPLATES)("%s has a title, words and no missing message", (template) => {
    const data = SAMPLE[template];
    expect(data, `add sample data for ${template}`).toBeDefined();
    const text = describeNotice(template, data!, EN, "en");
    expect(text.title).not.toBe(EN("unknown"));
    expect(text.title).not.toMatch(/notifications\.templates/);
    expect(text.body ?? "").not.toMatch(/notifications\.templates/);
  });

  it("puts the sender's values into the words", () => {
    expect(
      describeNotice(
        "procurement.request.created",
        SAMPLE["procurement.request.created"]!,
        EN,
        "en",
      ).body,
    ).toContain("CA-0042");
    expect(
      describeNotice("billing.statements.stale", SAMPLE["billing.statements.stale"]!, EN, "en")
        .body,
    ).toContain("November 2026");
    expect(
      describeNotice("tenders.deadline.soon", SAMPLE["tenders.deadline.soon"]!, EN, "en").body,
    ).toContain("Ascensoare Primăria");
  });

  it("links each notice to the page the bell opens", () => {
    const href = (template: string) => describeNotice(template, SAMPLE[template]!, EN, "en").href;
    expect(href("billing.statements.stale")).toBe("/billing/periods/2026-11");
    expect(href("projects.task.assigned")).toBe(`/projects/${ID}?task=${ID2}`);
    expect(href("procurement.goods.received")).toBe(`/procurement/requests/${ID}`);
    expect(href("tenders.suggestions.new")).toBe("/procurement/tenders");
    expect(href("backups.dump.downloaded")).toBe("/admin/audit?f.module=backups");
    expect(href("tenders.tender.changed")).toBe(`/procurement/tenders/${ID}`);
    expect(href("tasks.task.done")).toBe(`/tasks?task=${ID}`);
    expect(href("tasks.meeting.invited")).toBe(`/tasks?view=calendar&meeting=${ID}`);
    expect(href("sales.offer.decided")).toBe(`/sales/opportunities/${ID}`);
    expect(href("sales.milestone.due")).toBe("/billing/milestones");
    expect(href("billing.email.failed")).toBe(`/billing/statements/${ID}`);
    expect(href("telegram.chat.pending")).toBe("/admin/telegram");
    expect(href("platform.outbox.gave_up")).toBeUndefined();
  });

  it("says a meeting's time in Chisinau and who answered what (ADR-099)", () => {
    const reminder = describeNotice(
      "tasks.meeting.reminder",
      SAMPLE["tasks.meeting.reminder"]!,
      EN,
      "en",
    );
    expect(`${reminder.title} ${reminder.body ?? ""}`).toContain("Planning");
    expect(`${reminder.title} ${reminder.body ?? ""}`).toMatch(/09:00/);
    const answered = describeNotice(
      "tasks.meeting.answered",
      SAMPLE["tasks.meeting.answered"]!,
      EN,
      "en",
    );
    expect(`${answered.title} ${answered.body ?? ""}`).toContain("Ion Rusu");
    expect(`${answered.title} ${answered.body ?? ""}`).not.toContain("not_going");
  });

  it("never builds a link from a value that is not an id", () => {
    expect(
      describeNotice(
        "procurement.request.created",
        { requestId: "../../admin", number: "CA-1" },
        EN,
        "en",
      ).href,
    ).toBeUndefined();
    expect(
      describeNotice("billing.statements.stale", { month: "2026-13", count: 1 }, EN, "en").href,
    ).toBeUndefined();
  });

  it("tells approved and returned offers apart", () => {
    const approved = describeNotice(
      "sales.offer.decided",
      SAMPLE["sales.offer.decided"]!,
      EN,
      "en",
    );
    const returned = describeNotice(
      "sales.offer.decided",
      { ...SAMPLE["sales.offer.decided"]!, decision: "returned" },
      EN,
      "en",
    );
    expect(approved.title).not.toBe(returned.title);
  });

  it("speaks the reader's language and says 'unknown' for a template it does not know", () => {
    const RU = t(ru as typeof en, "ru");
    expect(
      describeNotice(
        "procurement.request.created",
        SAMPLE["procurement.request.created"]!,
        RU,
        "ru",
      ).title,
    ).toMatch(/[А-я]/);
    expect(describeNotice("nope.unknown", {}, EN, "en")).toEqual({ title: EN("unknown") });
  });
});

describe("notice kinds (ADR-097)", () => {
  it("puts every template in one kind, and every kind has templates", () => {
    for (const template of NOTIFICATION_TEMPLATES) {
      expect(NOTICE_CATEGORIES).toContain(TEMPLATE_CATEGORY[template]);
      expect(categoryOf(template)).toBe(TEMPLATE_CATEGORY[template]);
    }
    for (const category of NOTICE_CATEGORIES) {
      expect(categoryPermissions(category).length).toBeGreaterThan(0);
    }
    expect(categoryOf("nope.unknown")).toBeUndefined();
  });

  it("names the permissions that bring a kind", () => {
    expect(categoryPermissions("procurement")).toEqual(["procurement.manage", "procurement.read"]);
    expect(categoryPermissions("tasks")).toEqual(
      expect.arrayContaining([NOTIFICATION_PERMISSIONS["tasks.task.assigned"], "projects.read"]),
    );
  });
});
