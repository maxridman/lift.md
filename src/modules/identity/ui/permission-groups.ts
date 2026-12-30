import { PERMISSION_CODES, type PermissionCode } from "@/platform/actor";

import { isExplicitOnly } from "../catalog";

/**
 * How the user and role pages lay out permissions (Max 2026-12-30): eight
 * sections close to the left menu, each split into subsections. Names are
 * under `permissionSections.*` and `permissionSubsections.*`.
 */
export const PERMISSION_LAYOUT = [
  { id: "general", subsections: ["overview", "tasks", "mail", "files", "news"] },
  { id: "register", subsections: ["clients", "elevators", "contracts", "imports"] },
  { id: "servicing", subsections: ["servicing", "maintenance"] },
  { id: "installation", subsections: ["installation"] },
  { id: "finance", subsections: ["acts", "payments", "month", "bank", "payroll"] },
  { id: "sales", subsections: ["sales", "tenders"] },
  { id: "projects", subsections: ["projects", "procurement"] },
  { id: "administration", subsections: ["users", "messages", "staff_data", "system"] },
] as const;

export type PermissionSectionId = (typeof PERMISSION_LAYOUT)[number]["id"];
export type PermissionSubsectionId = (typeof PERMISSION_LAYOUT)[number]["subsections"][number];

/** The one place of every permission: a new code does not compile until it has one. */
const PLACE: Record<PermissionCode, PermissionSubsectionId> = {
  "identity.user.manage": "users",
  "identity.role.manage": "users",
  "identity.self.manage": "news",
  "audit.read": "users",
  "register.read": "clients",
  "register.client.write": "clients",
  "register.building.write": "clients",
  "register.building.set_type": "clients",
  "register.elevator.write": "elevators",
  "register.contract.write": "contracts",
  "register.fee.write": "contracts",
  "register.billed.direct": "contracts",
  "register.import": "imports",
  "register.qr.manage": "elevators",
  "register.map.read": "elevators",
  "register.location.write": "elevators",
  "register.elevator.photo": "elevators",
  "register.elevator.serial": "elevators",
  "register.elevator.link_ups": "elevators",
  "register.contract.files.read": "contracts",
  "register.contract.files": "contracts",
  "companydir.read": "imports",
  "companydir.sync": "imports",
  "companydir.watch": "imports",
  "servicing.read": "servicing",
  "servicing.idle.write": "servicing",
  "servicing.idle.confirm": "servicing",
  "servicing.parts.write": "servicing",
  "servicing.parts.approve": "servicing",
  "servicing.log.write": "servicing",
  "servicing.assignment.write": "servicing",
  "billing.read": "payments",
  "billing.receivables.read": "payments",
  "billing.statement.generate": "acts",
  "billing.statement.approve": "acts",
  "billing.statement.correct": "acts",
  "billing.statement.manual_line": "acts",
  "billing.efactura.upload": "payments",
  "billing.payment.write": "payments",
  "billing.period.close": "month",
  "billing.period.reopen": "month",
  "billing.vat_rule.write": "month",
  "billing.export": "payments",
  "billing.email.send": "payments",
  "billing.receivable_type.manage": "payments",
  "billing.deferral.write": "payments",
  "billing.deferral.approve": "payments",
  "billing.act_edit.write": "acts",
  "billing.act_edit.approve": "acts",
  "notifications.template.manage": "messages",
  "notifications.client.send": "payments",
  "bank.read": "bank",
  "bank.import": "bank",
  "bank.match": "bank",
  "bank.expense.assign": "bank",
  "bank.settings.write": "bank",
  "admin.jobs.read": "system",
  "admin.integrations.manage": "system",
  "projects.read": "projects",
  "projects.task.work": "projects",
  "projects.task.write": "projects",
  "projects.manage": "projects",
  "procurement.read": "procurement",
  "procurement.request.create": "procurement",
  "procurement.manage": "procurement",
  "procurement.quote.read": "procurement",
  "procurement.sourcing.settings": "procurement",
  "procurement.sourcing.use": "procurement",
  "sales.read": "sales",
  "sales.write": "sales",
  "sales.offer.approve": "sales",
  "sales.contract.read": "sales",
  "sales.contract.register": "sales",
  "sales.milestone.write": "sales",
  "reporting.overview.read": "overview",
  "reporting.refresh": "overview",
  "payroll.read": "payroll",
  "payroll.write": "payroll",
  "payroll.approve": "payroll",
  "mail.connect": "mail",
  "mail.client.read": "mail",
  "mail.inbox.read": "mail",
  "mail.inbox.work": "mail",
  "mail.inbox.manage": "staff_data",
  "mail.signature.manage": "staff_data",
  "mail.erase": "staff_data",
  "files.private": "files",
  "files.shared": "files",
  "files.manage": "staff_data",
  "files.private.read_all": "staff_data",
  "files.link.create": "files",
  "printing.printers.manage": "system",
  "tasks.work": "tasks",
  "tasks.manage": "tasks",
  "telegram.chats.manage": "messages",
  "telegram.users.read": "messages",
  "telegram.review.maintenance": "maintenance",
  "telegram.review.installation": "installation",
  "roster.read": "maintenance",
  "roster.maintenance.manage": "maintenance",
  "roster.maintenance.member": "maintenance",
  "roster.installation.manage": "installation",
  "roster.installation.member": "installation",
  "tenders.read": "tenders",
  "tenders.decide": "tenders",
  "tenders.bid": "tenders",
  "tenders.settings": "tenders",
  "backups.download": "system",
  "help.read": "news",
  "help.notes.manage": "system",
  "currency.read": "news",
  "currency.manage": "bank",
  "news.read": "news",
  "news.propose": "news",
  "news.publish": "news",
  "suggestions.submit": "news",
  "suggestions.manage": "system",
  "assistant.use": "news",
  "assistant.manage": "system",
  "secretary.call": "news",
  "secretary.manage": "system",
};

export interface PermissionSectionCodes {
  id: PermissionSectionId;
  subsections: { id: PermissionSubsectionId; codes: PermissionCode[] }[];
}

/** Every permission by section and subsection, codes in catalog order. */
export function permissionsBySection(): PermissionSectionCodes[] {
  return PERMISSION_LAYOUT.map(({ id, subsections }) => ({
    id,
    subsections: subsections.map((sub: PermissionSubsectionId) => ({
      id: sub,
      codes: PERMISSION_CODES.filter((code) => PLACE[code] === sub),
    })),
  }));
}

/** The same for a role: explicit-only permissions (ADR-061) are never in one. */
export function rolePermissionsBySection(): PermissionSectionCodes[] {
  return permissionsBySection().map((section) => ({
    ...section,
    subsections: section.subsections
      .map((sub) => ({ ...sub, codes: sub.codes.filter((code) => !isExplicitOnly(code)) }))
      .filter((sub) => sub.codes.length > 0),
  }));
}

/** The i18n key of a permission's name under `permissions.*`. */
export const permissionKey = (code: string) => code.replaceAll(".", "_");
