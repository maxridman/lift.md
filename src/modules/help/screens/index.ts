import type { HelpScreenFile } from "../engine/article";
import elevatorBoard from "./elevator-board.json" with { type: "json" };
import stops from "./stops.json" with { type: "json" };
import parts from "./parts.json" with { type: "json" };
import servicingQueries from "./servicing-queries.json" with { type: "json" };
import billingPeriods from "./billing-periods.json" with { type: "json" };
import receivables from "./receivables.json" with { type: "json" };
import payments from "./payments.json" with { type: "json" };
import bank from "./bank.json" with { type: "json" };
import tasks from "./tasks.json" with { type: "json" };
import clients from "./clients.json" with { type: "json" };
import elevators from "./elevators.json" with { type: "json" };
import contracts from "./contracts.json" with { type: "json" };
import contractFiles from "./contract-files.json" with { type: "json" };
import projects from "./projects.json" with { type: "json" };
import purchaseRequests from "./purchase-requests.json" with { type: "json" };
import phone from "./phone.json" with { type: "json" };
import overview from "./overview.json" with { type: "json" };
import notifications from "./notifications.json" with { type: "json" };
import profile from "./profile.json" with { type: "json" };
import files from "./files.json" with { type: "json" };
import mail from "./mail.json" with { type: "json" };
import map from "./map.json" with { type: "json" };
import companies from "./companies.json" with { type: "json" };
import registerImport from "./register-import.json" with { type: "json" };
import registerChanges from "./register-changes.json" with { type: "json" };
import servicingRoster from "./servicing-roster.json" with { type: "json" };
import installationRoster from "./installation-roster.json" with { type: "json" };
import installationQueries from "./installation-queries.json" with { type: "json" };
import installationMaterials from "./installation-materials.json" with { type: "json" };
import projectTasks from "./project-tasks.json" with { type: "json" };
import usersScreens from "./users.json" with { type: "json" };
import rolesScreens from "./roles.json" with { type: "json" };
import adminAuditScreens from "./admin-audit.json" with { type: "json" };
import backupsScreens from "./backups.json" with { type: "json" };
import adminSettingsScreens from "./admin-settings.json" with { type: "json" };
import adminTelegramScreens from "./admin-telegram.json" with { type: "json" };
import emailSignaturesScreens from "./email-signatures.json" with { type: "json" };
import sharedInboxesScreens from "./shared-inboxes.json" with { type: "json" };
import notificationTemplatesScreens from "./notification-templates.json" with { type: "json" };
import printersScreens from "./printers.json" with { type: "json" };
import assistantScreens from "./assistant.json" with { type: "json" };
import smsScreens from "./sms.json" with { type: "json" };
import companyRegisterScreens from "./company-register.json" with { type: "json" };
import bankSettingsScreens from "./bank-settings.json" with { type: "json" };
import billingSettingsScreens from "./billing-settings.json" with { type: "json" };
import efacturaScreens from "./efactura.json" with { type: "json" };
import actApprovalsScreens from "./act-approvals.json" with { type: "json" };
import actEditsScreens from "./act-edits.json" with { type: "json" };
import billingMilestonesScreens from "./billing-milestones.json" with { type: "json" };
import salesScreens from "./sales.json" with { type: "json" };
import salesApprovalsScreens from "./sales-approvals.json" with { type: "json" };
import salesContractsScreens from "./sales-contracts.json" with { type: "json" };
import opportunityScreens from "./opportunity.json" with { type: "json" };
import currencyScreens from "./currency.json" with { type: "json" };
import suppliersScreens from "./suppliers.json" with { type: "json" };
import savingsScreens from "./savings.json" with { type: "json" };
import tendersScreens from "./tenders.json" with { type: "json" };
import tenderSettingsScreens from "./tender-settings.json" with { type: "json" };
import phoneScanScreens from "./phone-scan.json" with { type: "json" };
import secretaryScreens from "./secretary.json" with { type: "json" };

/**
 * Screenshot records written by `pnpm help:screens` (ADR-100), one JSON file
 * per article: picture sizes and marker boxes. The pictures are in
 * public/help/<article id>/. A new article with screenshots adds its file here.
 */
export const HELP_SCREENS: Readonly<Record<string, HelpScreenFile>> = {
  "elevator-board": elevatorBoard as HelpScreenFile,
  stops: stops as HelpScreenFile,
  parts: parts as HelpScreenFile,
  "servicing-queries": servicingQueries as HelpScreenFile,
  "billing-periods": billingPeriods as HelpScreenFile,
  receivables: receivables as HelpScreenFile,
  payments: payments as HelpScreenFile,
  bank: bank as HelpScreenFile,
  tasks: tasks as HelpScreenFile,
  clients: clients as HelpScreenFile,
  elevators: elevators as HelpScreenFile,
  contracts: contracts as HelpScreenFile,
  "contract-files": contractFiles as HelpScreenFile,
  projects: projects as HelpScreenFile,
  "purchase-requests": purchaseRequests as HelpScreenFile,
  phone: phone as HelpScreenFile,
  overview: overview as HelpScreenFile,
  notifications: notifications as HelpScreenFile,
  profile: profile as HelpScreenFile,
  files: files as HelpScreenFile,
  mail: mail as HelpScreenFile,
  map: map as HelpScreenFile,
  companies: companies as HelpScreenFile,
  "register-import": registerImport as HelpScreenFile,
  "register-changes": registerChanges as HelpScreenFile,
  "servicing-roster": servicingRoster as HelpScreenFile,
  "installation-roster": installationRoster as HelpScreenFile,
  "installation-queries": installationQueries as HelpScreenFile,
  "installation-materials": installationMaterials as HelpScreenFile,
  "project-tasks": projectTasks as HelpScreenFile,
  users: usersScreens as HelpScreenFile,
  roles: rolesScreens as HelpScreenFile,
  "admin-audit": adminAuditScreens as HelpScreenFile,
  backups: backupsScreens as HelpScreenFile,
  "admin-settings": adminSettingsScreens as HelpScreenFile,
  "admin-telegram": adminTelegramScreens as HelpScreenFile,
  "shared-inboxes": sharedInboxesScreens as HelpScreenFile,
  "email-signatures": emailSignaturesScreens as HelpScreenFile,
  "notification-templates": notificationTemplatesScreens as HelpScreenFile,
  printers: printersScreens as HelpScreenFile,
  assistant: assistantScreens as HelpScreenFile,
  sms: smsScreens as HelpScreenFile,
  "company-register": companyRegisterScreens as HelpScreenFile,
  "bank-settings": bankSettingsScreens as HelpScreenFile,
  "billing-settings": billingSettingsScreens as HelpScreenFile,
  efactura: efacturaScreens as HelpScreenFile,
  "act-approvals": actApprovalsScreens as HelpScreenFile,
  "act-edits": actEditsScreens as HelpScreenFile,
  "billing-milestones": billingMilestonesScreens as HelpScreenFile,
  sales: salesScreens as HelpScreenFile,
  "sales-approvals": salesApprovalsScreens as HelpScreenFile,
  "sales-contracts": salesContractsScreens as HelpScreenFile,
  opportunity: opportunityScreens as HelpScreenFile,
  currency: currencyScreens as HelpScreenFile,
  suppliers: suppliersScreens as HelpScreenFile,
  savings: savingsScreens as HelpScreenFile,
  tenders: tendersScreens as HelpScreenFile,
  "tender-settings": tenderSettingsScreens as HelpScreenFile,
  "phone-scan": phoneScanScreens as HelpScreenFile,
  secretary: secretaryScreens as HelpScreenFile,
};
