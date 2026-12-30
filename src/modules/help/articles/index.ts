import type { HelpArticle } from "../engine/article";
import { elevatorBoard } from "./elevator-board";
import { home } from "./home";
import { overview } from "./overview";
import { notifications } from "./notifications";
import { profile } from "./profile";
import { files } from "./files";
import { mail } from "./mail";
import { map } from "./map";
import { companies } from "./companies";
import { registerImport } from "./register-import";
import { contractFiles } from "./contract-files";
import { registerChanges } from "./register-changes";
import { servicingRoster } from "./servicing-roster";
import { installationRoster } from "./installation-roster";
import { installationQueries } from "./installation-queries";
import { installationMaterials } from "./installation-materials";
import { projectTasks } from "./project-tasks";
import { users } from "./users";
import { roles } from "./roles";
import { adminAudit } from "./admin-audit";
import { backups } from "./backups";
import { adminSettings } from "./admin-settings";
import { adminTelegram } from "./admin-telegram";
import { emailSignatures } from "./email-signatures";
import { sharedInboxes } from "./shared-inboxes";
import { notificationTemplates } from "./notification-templates";
import { printers } from "./printers";
import { assistant } from "./assistant";
import { secretary } from "./secretary";
import { sms } from "./sms";
import { companyRegister } from "./company-register";
import { bankSettings } from "./bank-settings";
import { billingSettings } from "./billing-settings";
import { efactura } from "./efactura";
import { actApprovals } from "./act-approvals";
import { actEdits } from "./act-edits";
import { billingMilestones } from "./billing-milestones";
import { payroll } from "./payroll";
import { payrollEmployees } from "./payroll-employees";
import { payrollSettings } from "./payroll-settings";
import { sales } from "./sales";
import { salesApprovals } from "./sales-approvals";
import { salesContracts } from "./sales-contracts";
import { opportunity } from "./opportunity";
import { savings } from "./savings";
import { suppliers } from "./suppliers";
import { tenders } from "./tenders";
import { tenderSettings } from "./tender-settings";
import { phoneScan } from "./phone-scan";
import { stops } from "./stops";
import { parts } from "./parts";
import { servicingQueries } from "./servicing-queries";
import { billingPeriods } from "./billing-periods";
import { receivables } from "./receivables";
import { payments } from "./payments";
import { bank } from "./bank";
import { tasks } from "./tasks";
import { currency } from "./currency";
import { clients } from "./clients";
import { elevators } from "./elevators";
import { contracts } from "./contracts";
import { projects } from "./projects";
import { purchaseRequests } from "./purchase-requests";
import { phone } from "./phone";
import { improvementRequests } from "./improvement-requests";
import { news } from "./news";
import { suggestions } from "./suggestions";

/** Every help article (ADR-100). A new article is added here and its pages leave the backlog. */
export const HELP_ARTICLES: readonly HelpArticle[] = [
  elevatorBoard,
  suggestions,
  improvementRequests,
  news,
  stops,
  parts,
  servicingQueries,
  billingPeriods,
  actEdits,
  actApprovals,
  receivables,
  payments,
  bank,
  tasks,
  clients,
  elevators,
  contracts,
  projects,
  purchaseRequests,
  phone,
  home,
  overview,
  currency,
  notifications,
  profile,
  files,
  mail,
  map,
  companies,
  registerImport,
  contractFiles,
  registerChanges,
  servicingRoster,
  installationRoster,
  installationQueries,
  installationMaterials,
  projectTasks,
  users,
  roles,
  adminAudit,
  backups,
  adminSettings,
  adminTelegram,
  sharedInboxes,
  emailSignatures,
  notificationTemplates,
  printers,
  assistant,
  secretary,
  sms,
  companyRegister,
  bankSettings,
  billingSettings,
  efactura,
  billingMilestones,
  payroll,
  payrollEmployees,
  payrollSettings,
  sales,
  salesApprovals,
  salesContracts,
  opportunity,
  suppliers,
  savings,
  tenders,
  tenderSettings,
  phoneScan,
];
