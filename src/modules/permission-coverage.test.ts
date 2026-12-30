import * as assistant from "@/modules/assistant";
import * as audit from "@/modules/audit";
import * as bank from "@/modules/bank";
import * as billing from "@/modules/billing";
import * as companydir from "@/modules/companydir";
import * as documents from "@/modules/documents";
import * as files from "@/modules/files";
import * as help from "@/modules/help";
import * as identity from "@/modules/identity";
import * as mail from "@/modules/mail";
import * as notifications from "@/modules/notifications";
import * as payroll from "@/modules/payroll";
import * as printing from "@/modules/printing";
import * as currency from "@/modules/currency";
import * as procurement from "@/modules/procurement";
import * as projects from "@/modules/projects";
import * as register from "@/modules/register";
import * as reporting from "@/modules/reporting";
import * as roster from "@/modules/roster";
import * as sales from "@/modules/sales";
import * as secretary from "@/modules/secretary";
import * as servicing from "@/modules/servicing";
import * as tasks from "@/modules/tasks";
import * as telegram from "@/modules/telegram";
import * as suggestions from "@/modules/suggestions";
import * as tenders from "@/modules/tenders";
import type { UserActor } from "@/platform/actor";
import { Forbidden } from "@/platform/problem";

/**
 * Permission coverage (ROADMAP M1, docs/TESTING.md section 4): every
 * exported service or query function refuses an actor without permissions
 * before it touches the database. A new export must be listed in SERVICES
 * (with where its ActorContext goes) or in NOT_SERVICES with the reason.
 */
const MODULES = {
  assistant,
  audit,
  bank,
  billing,
  companydir,
  documents,
  files,
  help,
  identity,
  mail,
  notifications,
  payroll,
  printing,
  currency,
  procurement,
  projects,
  register,
  reporting,
  roster,
  sales,
  secretary,
  servicing,
  tasks,
  telegram,
  suggestions,
  tenders,
} as const;

/** Position of the ActorContext argument; most are (db, ctx, ...). */
const SERVICES: Record<string, number> = {
  "mail.previewSignature": 0,
  "audit.history": 0,
  "audit.searchAudit": 0,
  "audit.auditActors": 0,
  "identity.canEndSessions": 0,
  "identity.canSetPhoto": 0,
  "identity.createUser": 2,
  "identity.updateUser": 2,
  "identity.resendSetPasswordLink": 2,
  "identity.sendPasswordReset": 2,
  "register.importTemplate": 0,
  "register.readMapTiles": 0,
  // Help (ADR-100): articles live in code, so the services take no database.
  "help.getHelpForPage": 0,
  "help.getHelpGuide": 0,
  "assistant.getAssistantGuide": 0,
  "help.getHelpArticle": 0,
  "help.listHelpArticles": 0,
  "help.searchHelp": 0,
};

/** Exports that are not permission-checked services, and why. */
const NOT_SERVICES: Record<string, string> = {
  "files.allows": "pure engine",
  "billing.sameAddress": "pure comparison of two typed addresses (ADR-114)",
  "identity.actorForOpenSession":
    "builds the actor for a call from its open session, like currentActor (ADR-123)",
  "secretary.secretaryWorker": "builds the worker's system actor",
  "assistant.callCost": "pure engine",
  "assistant.searchCost": "pure engine",
  "procurement.findOffers":
    "no data access of its own: the worker passes in the models, who pays and what was found (ADR-108)",
  "assistant.decideAnswer":
    "no data access of its own: the worker passes in the help the person may read (ADR-105)",
  "audit.isAuditModule": "pure check of a module name for the Audit page filter",
  "tasks.titleFrom": "pure engine",
  "register.liftCodeIn": "pure engine (elevator code in free text, ADR-102)",
  "register.liftCodesIn": "pure engine (every elevator ID in free text, ADR-102)",
  "register.withoutLiftCodes": "pure engine (report text without elevator codes, ADR-102)",
  "register.startParamOfCode": "pure engine (Telegram link to one elevator, ADR-102)",
  "tasks.comparePressing": "pure engine",
  "tasks.compareTasks": "pure engine",
  "tasks.isOverdue": "pure engine",
  "tasks.formatMinute": "pure engine (a due time's HH:MM, ADR-099)",
  "tasks.parseMinute": "pure engine (HH:MM to minutes, ADR-099)",
  "tasks.sendCalendarReminders":
    "worker cron, no actor; rings the bell as its own tasks.work actor before meetings and timed tasks (ADR-099)",
  "tasks.sendDueReminders":
    "worker cron, no actor; rings the bell as its own tasks.work actor for reminders people set",
  "servicing.idleReasonKind": "pure engine (stop kind per reason, ADR-077)",
  "servicing.defaultBillingExclusion": "pure engine (billing default per reason, ADR-077)",
  "servicing.boardMonth": "pure engine (Elevator Board month, ADR-077)",
  "servicing.boardRows": "pure engine (Elevator Board rows, ADR-077)",
  "tasks.canSee": "pure helper (whether a reader sees a task, for screens)",
  "tasks.canSetStatus": "pure helper (whether a reader may close a task, for screens)",
  "printing.parseHostStatus": "pure engine",
  "printing.hostStatusReply": "pure engine",
  "printing.previewZpl": "pure engine",
  "printing.demoSecret": "pure helper (derives the demo printer's login)",
  "files.effectiveLevel": "pure engine",
  "notifications.fillTemplate": "pure helper (fills a client template's fields, ADR-086)",
  "notifications.describeNotice": "pure mapping of a bell notice to words and a link (ADR-097)",
  "notifications.quietUntil": "pure engine (quiet hours, ADR-097)",
  "notifications.fitsBurst": "pure engine (burst limit, ADR-097)",
  "identity.holdSession":
    "called by notifications in its own authorized change: locks a session row (ADR-119)",
  "notifications.pushEndpointAllowed": "pure engine (allowed push services, ADR-119)",
  "notifications.forgetPushDevices":
    "called by identity in its own authorized change (sign-out, ended session, ADR-119)",
  "notifications.requestPush":
    "worker handler (ADR-119): acts for the recipient with their current rights and settings",
  "notifications.sendPush": "worker handler (ADR-119): rechecks the recipient's rights",
  "notifications.sweepPush": "worker sweep (ADR-119): rechecks each held notice's right",
  "identity.deviceName": "pure engine (a device's name from its User-Agent)",
  "notifications.categoryOf": "pure lookup of a template's kind (ADR-097)",
  "notifications.categoryPermissions": "pure lookup of the permissions behind a kind (ADR-097)",
  "telegram.renderBellNotice": "pure: a bell notice's words and Open in CRM button (ADR-097)",
  "telegram.sendBellNotice":
    "worker handler (ADR-097): acts for the recipient with their current rights and settings",
  "telegram.sweepNotices":
    "worker sweep (ADR-097): rechecks each held notice's right before sending",
  "notifications.renderClientTemplate":
    "pure helper (a client template in the client's language, ADR-086)",
  "register.moldovanE164": "pure helper (normalises a Moldovan phone number, ADR-086)",
  "mail.sweepExpiredOauthCodes": "worker sweep, no actor",
  "mail.gatewayErrorCode": "pure helper (reads an error's code)",
  "mail.mailboxName": "pure helper (a mailbox's name in lists: its name or its address)",
  "bank.dedupHash": "pure engine",
  "bank.summarizeStatement": "pure engine",
  "bank.suggestCategory": "pure engine",
  "bank.matchCredit": "pure engine",
  "bank.extractReferences": "pure engine",
  "bank.efacturaKey": "pure engine",
  "bank.statementKey": "pure engine",
  "projects.advance": "pure engine",
  "projects.stepBack": "pure engine",
  "projects.changeStatus": "pure engine",
  "projects.designDone": "pure engine",
  "suggestions.taskListText": "pure engine (the planned requests as text)",
  "projects.prepaymentGate": "pure engine",
  "projects.createFakePrepayment": "fake of the PrepaymentPolicy port, for tests and seeds",
  "projects.createFakeCrew": "fake of the CrewPolicy port, for tests and seeds",
  "roster.hasCrew": "CrewPolicy port for projects; reveals only whether a project has an installer",
  "roster.canOpenRoster": "pure: reads the actor's own permissions, for navigation",
  "roster.covers": "pure",
  "roster.shownStatus": "pure",
  "roster.weekOf": "pure",
  "roster.weekStart": "pure",
  "currency.isForeignCurrency": "pure engine",
  "procurement.canCancel": "pure engine",
  "procurement.fromMilli": "pure engine",
  "procurement.receive": "pure engine",
  "procurement.statusOfLines": "pure engine",
  "procurement.toMilli": "pure engine",
  "sales.checkMove": "pure engine",
  "sales.siteIds": "pure form mapping",
  "sales.fromSiteForm": "pure form mapping",
  "sales.isOpen": "pure engine",
  "sales.needsClient": "pure engine",
  "sales.checkMilestones": "pure engine",
  "sales.splitByPercent": "pure engine",
  "sales.priceOffer": "pure engine",
  "projects.canWorkOn": "pure check for screens; services authorize",
  "projects.projectFromForm": "pure form mapping",
  "billing.isLockedFrom":
    "PeriodLock port for the register; reveals only whether months are closed",
  "billing.lateBillingMonth":
    "PeriodLock port for servicing; reveals only the month a late part bills in",
  "register.quarterlyContractOn":
    "asked by billing.lateBillingMonth inside an authorized change; returns only a contract id",
  "billing.contractActsFrom":
    "ContractActs port for the register; reveals only which months have a statement or work by hand",
  "billing.projectWorkVatRule":
    "VatPolicy port for sales offers; reveals only the installation-work VAT rule",
  "billing.vatRuleBasis": "VatPolicy port for sales offers; a rule's printed legal wording",
  "billing.statementPaidAmounts":
    "PrepaymentPolicy port for projects; reveals only what is paid on the given statements",
  "sales.signingMilestones":
    "PrepaymentPolicy port for projects; the amounts due on signing of a sales contract",
  "billing.documentSupplier":
    "SupplierDetails port for sales offers; the company's own printed details",
  "billing.closeBlocked": "pure",
  "billing.isEFacturaEndpoint": "pure",
  "billing.mergeOpenItems": "pure",
  "billing.planOldestFirst": "pure",
  "companydir.foldText": "pure engine (a text in plain Latin letters)",
  "companydir.normalizeCompanyName": "pure: the search form of a company name",
  "companydir.isStale": "pure: whether a run row went quiet",
  "audit.recordAudit": "the write half: called inside a service after its own authorize",
  "audit.lastActionAt":
    "the read half of a caller's cool-down: called after its own authorize, returns a time only",
  "reporting.homeAudience": "pure helper (which start page a person begins with, ADR-117)",
  "reporting.mainFigures": "pure: picks among figures getStartFigures already gated",
  "reporting.problemsOf": "pure engine",
  "reporting.rankProblems": "pure engine",
  "reporting.refreshErrorCode": "pure: maps a caught error to a stored code, no data access",
  "documents.safeOriginalName": "pure",
  "documents.contentDisposition": "pure",
  "documents.verifyUpload": "worker handler for an upload authorized when it began",
  "documents.sweepStaleUploads": "worker sweep, no actor",
  "documents.scanFile": "worker handler for a file authorized when it was stored",
  "documents.eraseFile": "worker handler for a purge authorized when it was queued (purgeFiles)",
  "documents.rescanFiles": "worker batch, no actor",
  "telegram.receiveUpdate": "webhook: authenticated by Telegram's secret header, stores only",
  "telegram.handleWebhook": "route handler: checks the secret header, then receiveUpdate",
  "telegram.checkTelegramLaunch":
    "Mini App sign-in before any actor: authenticated by Telegram's signature (ADR-066)",
  "telegram.processUpdate": "worker handler for a stored update; acts as the bot's system actor",
  "telegram.sweepTelegramInbox": "worker sweep, no actor",
  "telegram.sweepUnheardVoices":
    "worker sweep, no actor; lets the bot ask about voice reports never heard (empty transcript)",
  "telegram.sweepOpenVisits":
    "worker sweep, no actor; reminds a technician of a visit still open (CRM revision 2 T2)",
  "telegram.sweepWordlessMedia":
    "worker sweep, no actor; asks once for the problem when a visit has only photos (ADR-087)",
  "telegram.causeId": "pure helper (a reply's id from its cause)",
  "telegram.sendOutbound": "worker handler for a message an authorized change queued",
  "telegram.fetchMedia":
    "worker handler for a file of a kept report; stores it as the bot acting for the sender",
  "servicing.sendUpsReminders":
    "worker cron, no actor; reads as its own servicing actor, writes only notices and reminder days (ADR-118)",
  "servicing.latestReturnDay": "pure helper (the latest day a stop may end on)",
  "servicing.transcribeVisitVoice":
    "worker job, no actor (acts as worker:servicing with servicing.read)",
  "telegram.transcribeVoice":
    "worker handler for a scanned voice note of a kept report; reads it as the bot",
  "telegram.sweepUnstructuredReports":
    "worker sweep, no actor; hands stale reports to review without the model",
  "telegram.sendTaskNotice":
    "worker handler for a task notice an authorized change emitted; DMs only the task's own assignee (ADR-089)",
  "telegram.sendIdleReminders":
    "worker cron, no actor; reads stops as its own servicing.read actor, writes only reminders",
  "telegram.understandMessage":
    "worker job: a report's words before its lift is known, as the bot itself (no caller actor)",
  "telegram.sweepAutoClose":
    "worker sweep, no actor; closes the day's open visits at 20:00 as its own system actor (bot v2)",
  "telegram.sweepVisitChats":
    "worker sweep, no actor; deletes a closed visit's chat messages, leaving its card (bot v2)",
  "telegram.classifyVisit":
    "worker handler for a visit a technician closed; writes the extra status with that technician's own permissions (bot v2)",
  "telegram.structureMessage":
    "worker handler for a kept report; writes suggestions that change nothing until reviewed",
  "files.linkCookieName": "pure helper (a cookie's name)",
  "files.visitorAddress": "pure helper (which addresses count as one visitor)",
  "tasks.readCalendarFeed":
    "no session: the link's secret is the credential; reads as its owner with their rights now (ADR-099)",
  "files.openLink":
    "a visitor without an account; the link's address and password decide (ADR-111)",
  "files.viewLink": "a visitor without an account; reads with the link author's current rights",
  "files.downloadFromLink":
    "a visitor without an account; reads with the link author's current rights",
  "identity.effectivePermissions": "pure engine",
  "identity.roleDefaults": "pure catalog",
  "identity.syncCatalog": "migration-time seed, no actor",
  "identity.actorForSession": "builds the actor from a session",
  "identity.actorOnBehalfOf": "builds the worker actor for a user",
  "identity.createAuth": "auth wiring",
  "identity.currentActor": "builds the request actor",
  "identity.getAuth": "auth wiring",
  "identity.issueSetPasswordLink": "called by user services after their authorize",
  "identity.checkSession": "pure session policy",
  "identity.sessionPolicy": "pure session policy",
  "identity.createFirstAdmin": "CLI only; refused once an active admin exists",
  "identity.runAction": "action runner; the service inside authorizes",
  "identity.apiRoute": "route runner; the service inside authorizes",
  "identity.assistantApiRoute": "route runner; each handler's service authorizes",
  "identity.tilesApiRoute": "route runner (tiles rate class); the service inside authorizes",
  "identity.linkDeps": "auth wiring",
  "identity.telegramSignIn":
    "sign-in route before any actor: Telegram's signature, then identity's own refusals (ADR-066)",
  "notifications.deliver": "worker handler for an already-authorized request",
  "notifications.expireStaleDeliveries": "worker sweep, no actor",
  "notifications.requestAuthEmail": "called by identity after its own authorize",
  "notifications.renderAuthEmail": "pure template",
  "notifications.requestAuthSms":
    "called by identity after its own authorize (sign-in code step, own phone check)",
  "notifications.renderAuthSms": "pure template",
  "notifications.smsAvailable":
    "yes/no asked inside identity's checked flows; returns nothing about the account",
  "notifications.renderDocumentEmail": "pure template",
  "register.checkIdno": "pure",
  "register.isValidIban": "pure",
  "register.normalizeIban": "pure",
  "register.normalizeIdno": "pure",
  "register.canSeeFees": "pure check on an actor",
};

const noOne: UserActor = {
  kind: "user",
  userId: "00000000-0000-7000-8000-000000000001",
  role: "technician",
  permissions: new Set(),
  requestId: "permission-coverage",
};

/** Any use of the database fails the test: authorize must come first. */
const untouchable: unknown = new Proxy(
  {},
  {
    get() {
      throw new Error("touched the database before authorize");
    },
  },
);

const exported = Object.entries(MODULES).flatMap(([module, api]) =>
  Object.entries(api)
    .filter(([, value]) => typeof value === "function" && !/^[A-Z]/.test(value.name))
    .map(([name, fn]) => ({ id: `${module}.${name}`, fn: fn as (...a: unknown[]) => unknown })),
);

describe("permission coverage", () => {
  it("classifies every exported function", () => {
    const unknown = exported
      .map((e) => e.id)
      .filter((id) => !(id in NOT_SERVICES) && !id.endsWith("Schema"));
    expect(unknown.length).toBeGreaterThan(40);
    for (const id of Object.keys(NOT_SERVICES)) expect(exported.map((e) => e.id)).toContain(id);
  });

  const services = exported.filter((e) => !(e.id in NOT_SERVICES));
  it.each(services.map((s) => [s.id, s.fn] as const))(
    "%s refuses an actor without permission",
    async (id, fn) => {
      const at = SERVICES[id] ?? 1;
      const args: unknown[] = [untouchable, untouchable, {}, {}, {}];
      args[at] = noOne;
      let error: unknown;
      try {
        await fn(...args);
      } catch (caught) {
        error = caught;
      }
      expect(error, id).toBeInstanceOf(Forbidden);
    },
  );
});
