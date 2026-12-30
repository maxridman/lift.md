import { Forbidden } from "../problem/problem";

/**
 * Actor and permission check (docs/SECURITY.md section 2). Phase 3 builds
 * ActorContext from the session and loads effective permissions from the
 * database. Hiding UI is never security: every exported service and query
 * calls `authorize` before anything else.
 */
export const ROLE_CODES = [
  "global_admin",
  "admin",
  "management",
  "accounting",
  "servicing",
  "technician",
  "projects",
  "installation",
  "sales",
  "legal",
  "procurement",
  // CRM revision 2 PR C (ADR-081): runs the installation team and its roster.
  "installation_head",
] as const;
/** A built-in role, defined in code (docs/SECURITY.md section 2). */
export type BuiltinRole = (typeof ROLE_CODES)[number];
/**
 * A role's code: a built-in role or one the Global Admin created in the app
 * (ADR-045). Which codes exist is in identity.role.
 */
export type RoleCode = string;

/** MVP catalog from SECURITY.md; `projects.read` reserves the M4 name used by navigation. */
export const PERMISSION_CODES = [
  "identity.user.manage",
  "identity.role.manage",
  "identity.self.manage",
  "audit.read",
  "register.read",
  "register.client.write",
  "register.building.write",
  "register.building.set_type",
  "register.elevator.write",
  "register.contract.write",
  "register.fee.write",
  // Changing a billed contract without that approval: no role default (ADR-114).
  "register.billed.direct",
  "register.import",
  "register.qr.manage",
  "register.map.read",
  "register.location.write",
  "register.elevator.photo",
  "register.elevator.serial",
  "register.elevator.link_ups",
  "register.contract.files.read",
  "register.contract.files",
  "companydir.read",
  "companydir.sync",
  "companydir.watch",
  "servicing.read",
  "servicing.idle.write",
  "servicing.idle.confirm",
  "servicing.parts.write",
  "servicing.parts.approve",
  "servicing.log.write",
  "servicing.assignment.write",
  "billing.read",
  "billing.receivables.read",
  "billing.statement.generate",
  "billing.statement.approve",
  "billing.statement.correct",
  "billing.statement.manual_line",
  "billing.efactura.upload",
  "billing.payment.write",
  "billing.period.close",
  "billing.period.reopen",
  "billing.vat_rule.write",
  "billing.export",
  "billing.email.send",
  "billing.receivable_type.manage",
  "billing.deferral.write",
  "billing.deferral.approve",
  // Editing draft acts, applied once the Head of Servicing approves (ADR-114).
  "billing.act_edit.write",
  "billing.act_edit.approve",
  "notifications.template.manage",
  "notifications.client.send",
  "bank.read",
  "bank.import",
  "bank.match",
  "bank.expense.assign",
  "bank.settings.write",
  "admin.jobs.read",
  "admin.integrations.manage",
  "projects.read",
  "projects.task.work",
  "projects.task.write",
  "projects.manage",
  "procurement.read",
  "procurement.request.create",
  "procurement.manage",
  // Purchase prices and import rates (ADR-106).
  "procurement.quote.read",
  "procurement.sourcing.settings",
  // Searching the web for a part (ADR-108). Global Admin only until its test on real parts.
  "procurement.sourcing.use",
  "sales.read",
  "sales.write",
  "sales.offer.approve",
  "sales.contract.read",
  "sales.contract.register",
  "sales.milestone.write",
  "reporting.overview.read",
  "reporting.refresh",
  "payroll.read",
  "payroll.write",
  "payroll.approve",
  "mail.connect",
  "mail.client.read",
  "mail.inbox.read",
  "mail.inbox.work",
  "mail.inbox.manage",
  "mail.signature.manage",
  "mail.erase",
  "files.private",
  "files.shared",
  "files.manage",
  "files.private.read_all",
  // Links for people outside the company (ADR-111, step 4).
  "files.link.create",
  "printing.printers.manage",
  "tasks.work",
  "tasks.manage",
  "telegram.chats.manage",
  "telegram.users.read",
  "telegram.review.maintenance",
  "telegram.review.installation",
  // Rosters (CRM revision 2 PR C, ADR-081).
  "roster.read",
  "roster.maintenance.manage",
  "roster.maintenance.member",
  "roster.installation.manage",
  "roster.installation.member",
  // Public tenders from MTender (ADR-095).
  "tenders.read",
  "tenders.decide",
  "tenders.bid",
  "tenders.settings",
  // Administration > Backups (ADR-096): Global Admin only, in no built-in role.
  "backups.download",
  // In-app Help (ADR-100): every staff role reads the help for the pages it can open.
  "help.read",
  // Company notes under help articles (ADR-100 step 6): Global Admin and Admin.
  "help.notes.manage",
  // News (ADR-100 part B).
  // Exchange rates (ADR-107): read by everyone, our bank's rates typed by accounting.
  "currency.read",
  "currency.manage",
  "news.read",
  "news.propose",
  "news.publish",
  // Improvement requests (ADR-100 part C).
  "suggestions.submit",
  "suggestions.manage",
  // The CRM assistant (ADR-105): asking, and its budget and cost. Global Admin only in the pilot.
  "assistant.use",
  "assistant.manage",
  // The voice secretary (ADR-123): calling it, and its character, formats and cost. Global Admin only in the pilot.
  "secretary.call",
  "secretary.manage",
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

export type UserActor = {
  kind: "user";
  userId: string;
  role: RoleCode;
  permissions: ReadonlySet<PermissionCode>;
  requestId: string;
  locale?: "ro" | "ru" | "en";
  /** For display only (the shell's user menu); never for decisions. */
  name?: string;
  /**
   * The role signs in as a field role (session class "field": technicians,
   * installers). Picks the start page (phone field home), never permissions.
   */
  field?: boolean;
  /** The session was opened by the Telegram Mini App. Picks pages, never permissions. */
  viaTelegram?: boolean;
  email?: string;
  ip?: string;
  userAgent?: string;
  /** The session this request came on: spared by "Sign out everywhere" on one's own page. */
  sessionId?: string;
};

/** A worker job. It holds only the permissions its job needs, never all of them. */
export type SystemActor = {
  kind: "system";
  name: `worker:${string}` | `cli:${string}`;
  permissions: ReadonlySet<PermissionCode>;
  requestId: string;
  onBehalfOf?: string;
  /** The role of the user the job acts for (department lists such as "my tasks"). */
  onBehalfOfRole?: string;
};

export type ActorContext = UserActor | SystemActor;

export function systemActor(
  name: SystemActor["name"],
  permissions: readonly PermissionCode[],
  options: { requestId: string; onBehalfOf?: string; onBehalfOfRole?: string },
): SystemActor {
  return { kind: "system", name, permissions: new Set(permissions), ...options };
}

export function can(actor: ActorContext | null | undefined, permission: PermissionCode): boolean {
  return actor?.permissions.has(permission) ?? false;
}

/** Throws Forbidden (403) unless the actor holds the permission. */
export function authorize(actor: ActorContext, permission: PermissionCode): void {
  if (!actor.permissions.has(permission)) throw new Forbidden(permission);
}

/**
 * The user a change is recorded against: the user, or the user a worker acts
 * for (ADR-047). A system actor acting for nobody may not change business data.
 */
export function actingUser(ctx: ActorContext, permission?: PermissionCode): string {
  if (ctx.kind === "user") return ctx.userId;
  if (ctx.onBehalfOf) return ctx.onBehalfOf;
  throw new Forbidden(permission);
}
