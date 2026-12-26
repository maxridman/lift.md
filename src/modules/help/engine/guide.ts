import type { PermissionCode } from "@/platform/actor";

import { routeMatches } from "./match";

/**
 * On-screen guides (ADR-105 step 1): a how-to of a help article played on the
 * real window. A guide has no text of its own: each step shows one of the
 * how-to's written steps next to the control it talks about. Pure.
 */

/**
 * What a control does, which decides how the player treats it:
 * - look: only shown;
 * - open: a button or tab that changes nothing; Next presses it;
 * - choose: the person picks a record (a row, a stop's button); the player waits;
 * - fill: a field the person fills in;
 * - commit: changes data; the player points at it and never presses it.
 */
export type GuideTargetKind = "look" | "open" | "choose" | "fill" | "commit";

/**
 * Every control a guide may point at. The key is the control's `guideId`
 * (rendered as `data-guide`). Drawer forms name theirs by themselves:
 * `<formId>.<field>` and `<formId>.submit`; tables are `table.<tableId>`. guides.test.ts keeps this list
 * and the code in step.
 */
export const GUIDE_TARGETS = {
  "stops.queue": "look",
  "stops.state": "commit",
  "stops.confirm": "choose",
  "stops.confirm-yes": "commit",
  "stops.back": "choose",
  "servicing-queue-back.returnedOn": "fill",
  "servicing-queue-back.submit": "commit",

  "parts.queue": "look",
  "parts.approve": "choose",
  "approve-part.unitPriceBani": "fill",
  "approve-part.orderThroughProcurement": "fill",
  "approve-part.submit": "commit",

  "table.billing-periods": "choose",
  "billing.checklist": "look",
  "billing.generate": "commit",
  "table.billing-review": "choose",
  "billing.approve": "open",
  "billing.approve-yes": "commit",
  "billing.change-amount": "choose",
  "line-amount.scope": "fill",
  "line-amount.amountBani": "fill",
  "line-amount.reason": "fill",
  "line-amount.submit": "commit",

  "clients.new": "open",
  "clients.register-search": "fill",
  "create-client.legalAddress": "fill",
  "create-client.submit": "commit",
  "table.register-clients": "choose",
  "buildings.new": "open",
  "add-building.type": "fill",
  "add-building.submit": "commit",
  "elevators.new": "choose",
  "add-elevator.kind": "fill",
  "add-elevator.submit": "commit",

  "bank.upload": "look",
  "bank.file": "fill",
  "bank.upload-send": "commit",
  "bank.totals": "look",
  "bank.import": "open",
  "bank.import-yes": "commit",

  "tasks.new": "open",
  "task-create.title": "fill",
  "task-create.assigneeId": "fill",
  "task-create.dueOn": "fill",
  "task-create.submit": "commit",

  "board.elevator": "choose",
  "board.out": "open",
  "board-out.reason": "fill",
  "board-out.submit": "commit",
  "board.back": "open",
  "board-back.returnedOn": "fill",
  "board-back.submit": "commit",
  "board.to-confirm": "open",
  "board.confirm": "commit",
  "board.add": "open",
  "board-add.from": "fill",
  "board-add.until": "fill",
  "board-add.reason": "fill",
  "board-add.submit": "commit",
  "suggestions.tab.mine": "open",
  "table.suggestions-staff": "choose",
  "suggestions.comment": "fill",
  "suggestions.comment-add": "commit",
  "suggestions.tab.new": "open",
  "table.suggestions-manage": "choose",
  "suggestions.status": "open",
  "suggestion-status.status": "fill",
  "suggestion-status.submit": "commit",
  "suggestion-status.duplicateOfNumber": "fill",
  "news.new": "open",
  "news-post.kind": "fill",
  "news-post.action": "fill",
  "news-post.submit": "commit",
  "stops.reject": "choose",
  "stops.reject-yes": "commit",
  "parts.reject": "choose",
  "parts.reject-yes": "commit",
  "parts.set-price": "choose",
  "price-part.unitPriceBani": "fill",
  "price-part.submit": "commit",
  "queries.resolve": "choose",
  "queries.resolve-yes": "commit",
  "queries.reject": "choose",
  "queries.reject-yes": "commit",
  "queries.ask": "choose",
  "ask-query.toUserId": "fill",
  "ask-query.submit": "commit",
  "invoices.issue": "open",
  "invoices.yes": "commit",
  "invoices.send": "open",
  "drafts.delete": "open",
  "drafts.delete-yes": "commit",
  "statement.correct": "open",
  "statement.correct-yes": "commit",
  "period.close": "open",
  "period.close-yes": "commit",
  "receivables.add": "open",
  "add-receivable.clientId": "fill",
  "add-receivable.typeId": "fill",
  "add-receivable.description": "fill",
  "add-receivable.amountBani": "fill",
  "add-receivable.dueDate": "fill",
  "add-receivable.submit": "commit",
  "receivables.defer": "choose",
  "request-deferral.toDue": "fill",
  "request-deferral.reason": "fill",
  "request-deferral.submit": "commit",
  "payments.record": "open",
  "record-payment.clientId": "fill",
  "record-payment.receivedOn": "fill",
  "record-payment.amountBani": "fill",
  "record-payment.allocate": "fill",
  "record-payment.submit": "commit",
  "table.billing-payments": "choose",
  "payments.allocate": "open",
  "payments.allocate-yes": "commit",
  "payments.reverse": "choose",
  "payments.reverse-yes": "commit",
  "bank.tab.review": "open",
  "table.bank-queue-review": "choose",
  "bank.suggestions": "look",
  "bank.confirm": "commit",
  "bank.tab.debits": "open",
  "table.bank-queue-debits": "choose",
  "bank.categorize": "open",
  "bank-categorize.categoryId": "fill",
  "bank-categorize.remember": "fill",
  "bank-categorize.submit": "commit",
  "bank.tab.matched": "open",
  "table.bank-queue-matched": "choose",
  "bank.reverse": "open",
  "bank.reverse-yes": "commit",
  "table.tasks": "choose",
  "tasks.done": "commit",
  "tasks.note": "fill",
  "tasks.note-add": "commit",
  "tasks.remind": "open",
  "task-remind.every": "fill",
  "task-remind.submit": "commit",
  "clients.tab.bank": "open",
  "clients.bank-new": "open",
  "add-bank.iban": "fill",
  "add-bank.submit": "commit",
  "clients.tab.contacts": "open",
  "clients.contact-new": "open",
  "contact.fullName": "fill",
  "contact.submit": "commit",
  "clients.archive": "open",
  "clients.archive-yes": "commit",
  "table.register-elevators": "choose",
  "location.edit": "open",
  "location.save": "commit",
  "elevators.assign": "open",
  "elevator-assign.userId": "fill",
  "elevator-assign.submit": "commit",
  "clients.tab.contracts": "open",
  "clients.contract": "choose",
  "contracts.files-add": "open",
  "contracts.files-save": "commit",
  "contracts.attach": "open",
  "attach-elevator.elevatorId": "fill",
  "attach-elevator.coverageFrom": "fill",
  "attach-elevator.submit": "commit",
  "contracts.fee": "choose",
  "set-fee.fromMonth": "fill",
  "set-fee.monthlyFeeBani": "fill",
  "set-fee.submit": "commit",
  "contracts.end": "choose",
  "end-coverage.lastDay": "fill",
  "end-coverage.submit": "commit",
  "projects.new": "open",
  "project-create.title": "fill",
  "project-create.site": "fill",
  "project-create.managerId": "fill",
  "project-create.submit": "commit",
  "table.projects": "choose",
  "projects.advance": "open",
  "projects.advance-yes": "commit",
  "projects.tab.permits": "open",
  "permits.edit": "choose",
  "permit-edit.responsibleId": "fill",
  "permit-edit.documentNumber": "fill",
  "permit-edit.submit": "commit",
  "projects.request": "open",
  "purchase-request.stage": "fill",
  "purchase-request.lines": "fill",
  "purchase-request.submit": "commit",
  "requests.new": "open",
  "purchase-request.neededBy": "fill",
  "requests.tab.new": "open",
  "table.procurement-requests-new": "choose",
  "requests.order": "open",
  "request-order.supplierId": "fill",
  "request-order.orderReference": "fill",
  "request-order.submit": "commit",
  "requests.tab.ordered": "open",
  "table.procurement-requests-ordered": "choose",
  "requests.receive": "open",
  "quotes.add": "open",
  "purchase-quote.sellerName": "fill",
  "purchase-quote.fxRate": "fill",
  "purchase-quote.lines": "fill",
  "purchase-quote.toBorder": "fill",
  "purchase-quote.submit": "commit",
  "request-receive.lines": "fill",
  "request-receive.submit": "commit",
  "telegram.link": "commit",
  "notices.open": "open",
  "notices.kinds": "fill",
  "notices.save": "commit",
  "files.upload": "open",
  "files.add": "commit",
  "files.new-folder": "open",
  "files-folder-name.name": "fill",
  "files-folder-name.submit": "commit",
  "mail.connect": "commit",
  "map.missing": "open",
  "map.missing-yes": "commit",
  "table.register-company-search": "choose",
  "companies.add": "choose",
  "import.file": "fill",
  "import.upload": "commit",
  "import.commit": "open",
  "import.commit-yes": "commit",
  "contract-files.choose": "fill",
  "contract-files.start": "commit",
  "roster.assign": "open",
  "roster-assign-visit.personId": "fill",
  "roster-assign-visit.elevatorId": "fill",
  "roster-assign-visit.day": "fill",
  "roster-assign-visit.submit": "commit",
  "roster.cancel": "choose",
  "roster.cancel-yes": "commit",
  "roster-assign-crew.projectId": "fill",
  "roster-assign-crew.crew": "fill",
  "roster-assign-crew.startOn": "fill",
  "roster-assign-crew.endOn": "fill",
  "roster-assign-crew.submit": "commit",
  "users.new": "open",
  "create-user.name": "fill",
  "create-user.email": "fill",
  "create-user.role": "fill",
  "create-user.submit": "commit",
  "table.admin-users": "choose",
  "users.grant": "choose",
  "users.grant-save": "commit",
  "users.deactivate": "open",
  "users.deactivate-yes": "commit",
  "users.sign-out": "open",
  "users.sign-out-yes": "commit",
  "roles.new": "choose",
  "roles.permissions": "fill",
  "roles.save": "commit",
  "table.admin-roles": "choose",
  "roles.delete": "open",
  "roles.delete-yes": "commit",
  "telegram.group-approve": "choose",
  "telegram-group-approve.context": "fill",
  "telegram-group-approve.submit": "commit",
  "telegram.group-block": "choose",
  "telegram.group-block-yes": "commit",
  "telegram.unlink": "choose",
  "telegram.unlink-yes": "commit",
  "inboxes.connect": "open",
  "mail-connect-shared.address": "fill",
  "mail-connect-shared.submit": "commit",
  "signatures.edit": "choose",
  "signatures.text": "fill",
  "signatures.preview": "open",
  "signatures.save": "commit",
  "templates.new": "open",
  "add-client-template.name": "fill",
  "add-client-template.purpose": "fill",
  "add-client-template.channel": "fill",
  "add-client-template.submit": "commit",
  "templates.edit": "choose",
  "edit-client-template.archived": "fill",
  "edit-client-template.submit": "commit",
  "printers.new": "open",
  "add-printer.name": "fill",
  "add-printer.serial": "fill",
  "add-printer.submit": "commit",
  "printers.test": "commit",
  "assistant.budget": "open",
  "assistant-budget.monthlyBudgetUsd": "fill",
  "assistant-budget.submit": "commit",
  "sms.edit": "open",
  "sms-settings.token": "fill",
  "sms-settings.sender": "fill",
  "sms-settings.submit": "commit",
  "company-register.run": "commit",
  "company-register.upload": "open",
  "company-register.start": "commit",
  "bank-accounts.new": "open",
  "bank-account.label": "fill",
  "bank-account.iban": "fill",
  "bank-account.submit": "commit",
  "bank-accounts.archive": "choose",
  "bank-accounts.archive-yes": "commit",
  "bank-rules.archive": "choose",
  "bank-rules.archive-yes": "commit",
  "company.edit": "open",
  "company-profile.legalName": "fill",
  "company-profile.submit": "commit",
  "vat.new": "open",
  "vat-rule.buildingType": "fill",
  "vat-rule.lineKind": "fill",
  "vat-rule.treatment": "fill",
  "vat-rule.rateBp": "fill",
  "vat-rule.effectiveFrom": "fill",
  "vat-rule.submit": "commit",
  "receivable-types.new": "open",
  "add-receivable-type.name": "fill",
  "add-receivable-type.submit": "commit",
  "efactura.edit": "open",
  "efactura-settings.username": "fill",
  "efactura-settings.password": "fill",
  "efactura-settings.endpoint": "fill",
  "efactura-settings.submit": "commit",
  "milestones.tab.due": "open",
  "table.sales-milestones-due": "choose",
  "milestones.issue": "choose",
  "milestones.issue-yes": "commit",
  "payroll.open": "choose",
  "payroll.calculate": "commit",
  "payroll.line-add": "open",
  "payroll-line.employeeId": "fill",
  "payroll-line.kind": "fill",
  "payroll-line.amountBani": "fill",
  "payroll-line.submit": "commit",
  "payroll.approve": "open",
  "payroll.approve-yes": "commit",
  "payroll.reopen": "open",
  "payroll.reopen-yes": "commit",
  "employees.new": "open",
  "payroll-employee-new.name": "fill",
  "payroll-employee-new.employedFrom": "fill",
  "payroll-employee-new.submit": "commit",
  "employees.salary": "choose",
  "payroll-salary.amountBani": "fill",
  "payroll-salary.from": "fill",
  "payroll-salary.submit": "commit",
  "employees.edit": "choose",
  "payroll-employee-edit.employedTo": "fill",
  "payroll-employee-edit.submit": "commit",
  "payroll.bonus": "open",
  "payroll-bonus-rate.amountBani": "fill",
  "payroll-bonus-rate.from": "fill",
  "payroll-bonus-rate.submit": "commit",
  "sales.new": "open",
  "lead-create.prospectName": "fill",
  "lead-create.prospectPhone": "fill",
  "lead-create.source": "fill",
  "lead-create.submit": "commit",
  "approvals.list": "choose",
  "offers.approve": "open",
  "offer-approve.milestones": "fill",
  "offer-approve.submit": "commit",
  "offers.return": "open",
  "offers.return-yes": "commit",
  "sales-contracts.tab.awaiting_registration": "open",
  "sales-contracts.register": "choose",
  "register-contract.kind": "fill",
  "register-contract.number": "fill",
  "register-contract.signedOn": "fill",
  "register-contract.submit": "commit",
  "sales-contracts.milestones": "choose",
  "edit-milestones.milestones": "fill",
  "edit-milestones.submit": "commit",
  "sales.board": "choose",
  "sales.qualify": "open",
  "opportunity-qualify.site": "fill",
  "opportunity-qualify.submit": "commit",
  "sales.tab.offers": "open",
  "offers.new": "commit",
  "offers.edit": "open",
  "offer-edit.lines": "fill",
  "offer-edit.submit": "commit",
  "offers.send": "open",
  "offers.submit-yes": "commit",
  "suppliers.new": "open",
  "supplier.name": "fill",
  "supplier.submit": "commit",
  "suppliers.archive": "choose",
  "suppliers.archive-yes": "commit",
  "tenders.tab.suggestions": "open",
  "table.tenders-suggestions": "choose",
  "tenders.participate": "open",
  "tender-participate.submit": "commit",
  "tenders.tab.participating": "open",
  "table.tenders-participating": "choose",
  "tenders.fill-in": "open",
  "tender-participation.leadUserId": "fill",
  "tender-participation.platform": "fill",
  "tender-participation.status": "fill",
  "tender-participation.submit": "commit",
  "tenders.tab.declined": "open",
  "table.tenders-declined": "choose",
  "tenders.undo": "open",
  "tenders.undo-yes": "commit",
  "tenders.rule-new": "open",
  "tender-rule.kind": "fill",
  "tender-rule.value": "fill",
  "tender-rule.submit": "commit",
  "tenders.rule-switch": "commit",
  "tenders.settings-edit": "open",
  "tender-settings.platforms": "fill",
  "tender-settings.submit": "commit",

  "news.tab.proposed": "open",
  "news.list": "choose",
  "news.publish": "commit",
  "table.admin-backups": "choose",
  "elevators.qr": "look",
  "files.list": "choose",
  "files.share": "open",
  "files.person-add": "commit",
  "mail.compose": "choose",
  "mail.to": "fill",
  "mail.body": "fill",
  "mail.send": "commit",
  "map.list": "choose",
  "map.move": "open",
  "map.checked": "commit",
  "milestones.tab.invoiced": "open",
  "table.sales-milestones-invoiced": "choose",
} as const satisfies Record<string, GuideTargetKind>;

export type GuideTargetId = keyof typeof GUIDE_TARGETS;

export interface HelpGuideStep {
  /** Which written step of the how-to the bubble shows (0 = the first). */
  textStep: number;
  /** The page the step happens on, as a route: "/billing/periods/[month]". */
  page: string;
  /** Left out: the step is only "open this page" and is passed over once there. */
  target?: GuideTargetId;
  /** Only show the control here, whatever its kind ("review the list", without choosing a row). */
  look?: boolean;
  /** The control is not always there (a permission, a setting): pass over it when missing. */
  optional?: boolean;
}

export interface HelpGuide {
  /** Stable id, unique across all articles. */
  id: string;
  /** Which how-to of the article it plays (0 = the first). */
  howTo: number;
  /** The reader needs all of these: whoever can't finish the job isn't shown the guide. */
  permissions: readonly PermissionCode[];
  steps: readonly HelpGuideStep[];
}

/** One step as the player gets it: the reader's language, the control's kind resolved. */
export interface HelpGuideStepView {
  text: string;
  page: string;
  target?: GuideTargetId;
  kind?: GuideTargetKind;
  optional?: boolean;
}

export interface HelpGuideView {
  id: string;
  howTo: number;
  title: string;
  steps: readonly HelpGuideStepView[];
}

export function guideView(
  guide: HelpGuide,
  how: { title: string; steps: readonly string[] },
): HelpGuideView {
  return {
    id: guide.id,
    howTo: guide.howTo,
    title: how.title,
    steps: guide.steps.map((s) => ({
      text: how.steps[s.textStep] ?? "",
      page: s.page,
      ...(s.target ? { target: s.target, kind: s.look ? "look" : GUIDE_TARGETS[s.target] } : {}),
      ...(s.optional ? { optional: true } : {}),
    })),
  };
}

type Pages = readonly { page: string }[];

/** A page the player can link to by itself: it names no particular record. */
export const isFixedPage = (page: string): boolean => !page.includes("[");

/** Where to begin for a reader already on `path`: the first step of that page, else the start. */
export function startIndex(steps: Pages, path: string): number {
  return Math.max(
    0,
    steps.findIndex((s) => routeMatches(s.page, path)),
  );
}

/**
 * Where to go back to when the reader has left the step's page: the nearest
 * earlier step on a page the player can link to. Null when there is none.
 */
export function returnIndex(steps: Pages, index: number): number | null {
  for (let i = index; i >= 0; i--) {
    if (!isFixedPage(steps[i]!.page)) continue;
    // The first step of that page, so its opening steps are shown again.
    let first = i;
    while (first > 0 && steps[first - 1]!.page === steps[i]!.page) first--;
    return first;
  }
  return null;
}
