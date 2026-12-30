import type { Locator, Page } from "@playwright/test";

import { overviewShots } from "./shots/overview";
import { notificationsShots } from "./shots/notifications";
import { profileShots } from "./shots/profile";
import { filesShots } from "./shots/files";
import { mailShots } from "./shots/mail";
import { mapShots } from "./shots/map";
import { companiesShots } from "./shots/companies";
import { registerImportShots } from "./shots/register-import";
import { contractFilesShots } from "./shots/contract-files";
import { registerChangesShots } from "./shots/register-changes";
import { servicingRosterShots } from "./shots/servicing-roster";
import { installationRosterShots } from "./shots/installation-roster";
import { installationQueriesShots } from "./shots/installation-queries";
import { installationMaterialsShots } from "./shots/installation-materials";
import { projectTasksShots } from "./shots/project-tasks";
import { usersShots } from "./shots/users";
import { rolesShots } from "./shots/roles";
import { adminAuditShots } from "./shots/admin-audit";
import { backupsShots } from "./shots/backups";
import { adminSettingsShots } from "./shots/admin-settings";
import { adminTelegramShots } from "./shots/admin-telegram";
import { emailSignaturesShots } from "./shots/email-signatures";
import { sharedInboxesShots } from "./shots/shared-inboxes";
import { notificationTemplatesShots } from "./shots/notification-templates";
import { printersShots } from "./shots/printers";
import { assistantShots } from "./shots/assistant";
import { secretaryShots } from "./shots/secretary";
import { smsShots } from "./shots/sms";
import { companyRegisterShots } from "./shots/company-register";
import { bankSettingsShots } from "./shots/bank-settings";
import { billingSettingsShots } from "./shots/billing-settings";
import { efacturaShots } from "./shots/efactura";
import { billingMilestonesShots } from "./shots/billing-milestones";
import { salesShots } from "./shots/sales";
import { salesApprovalsShots } from "./shots/sales-approvals";
import { salesContractsShots } from "./shots/sales-contracts";
import { opportunityShots } from "./shots/opportunity";
import { savingsShots } from "./shots/savings";
import { suppliersShots } from "./shots/suppliers";
import { tendersShots } from "./shots/tenders";
import { tenderSettingsShots } from "./shots/tender-settings";
import { phoneScanShots } from "./shots/phone-scan";
import { stopsShots } from "./shots/stops";
import { partsShots } from "./shots/parts";
import { servicingQueriesShots } from "./shots/servicing-queries";
import { billingPeriodsShots } from "./shots/billing-periods";
import { actEditsShots } from "./shots/act-edits";
import { receivablesShots } from "./shots/receivables";
import { paymentsShots } from "./shots/payments";
import { bankShots } from "./shots/bank";
import { tasksShots } from "./shots/tasks";
import { currencyShots } from "./shots/currency";
import { clientsShots } from "./shots/clients";
import { elevatorsShots } from "./shots/elevators";
import { contractsShots } from "./shots/contracts";
import { projectsShots } from "./shots/projects";
import { purchaseRequestsShots } from "./shots/purchase-requests";
import { phoneShots } from "./shots/phone";

/**
 * What `pnpm help:screens` photographs (ADR-100). Each shot opens a window on
 * the demo data, optionally clicks into it, and names the parts to number.
 * Marker numbers are the article's screen-part numbers (1 = first part).
 * `label(key)` is the window's own text in the shot's language, so the
 * selectors work in ro, ru and en without extra attributes in the pages.
 */
export interface ShotContext {
  page: Page;
  label: (key: string) => string;
}

export interface ShotDefinition {
  article: string;
  id: string;
  /** Path after the locale, e.g. "/servicing/board". */
  path: (ctx: ShotContext) => string;
  /** Clicks to make before the picture (open a card, a tab). */
  prepare?: (ctx: ShotContext) => Promise<void>;
  markers: readonly { n: number; find: (ctx: ShotContext) => Locator }[];
}

const aria = (ctx: ShotContext, key: string, tag = "*") =>
  ctx.page.locator(`${tag}[aria-label="${ctx.label(key)}"]`).first();

/** Broken elevators of this month, so the picture shows stops and red days. */
const BOARD = "/servicing/board?state=out_broken";

/** The first elevator row of the Elevator Board list. */
const firstBoardRow = ({ page }: ShotContext) => page.locator("li[data-elevator]").first();

const BOARD_SHOTS: readonly ShotDefinition[] = [
  {
    article: "elevator-board",
    id: "board",
    path: () => BOARD,
    markers: [
      { n: 1, find: (c) => aria(c, "servicing.board.views") },
      { n: 2, find: (c) => aria(c, "servicing.board.filters") },
      { n: 3, find: (c) => aria(c, "servicing.board.search", "input") },
      { n: 4, find: (c) => aria(c, "servicing.board.groupBy") },
      { n: 5, find: (c) => aria(c, "servicing.board.city") },
      { n: 6, find: (c) => aria(c, "servicing.board.month") },
      { n: 7, find: (c) => firstBoardRow(c).locator("> span").nth(1) },
      { n: 8, find: (c) => firstBoardRow(c) },
    ],
  },
  {
    article: "elevator-board",
    id: "card",
    path: () => BOARD,
    prepare: async (c) => {
      await firstBoardRow(c).locator("button").first().click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 9, find: ({ page }) => page.getByRole("dialog") }],
  },
];

export const SHOTS: readonly ShotDefinition[] = [
  ...BOARD_SHOTS,
  ...stopsShots,
  ...partsShots,
  ...servicingQueriesShots,
  ...billingPeriodsShots,
  ...actEditsShots,
  ...receivablesShots,
  ...paymentsShots,
  ...bankShots,
  ...tasksShots,
  ...currencyShots,
  ...clientsShots,
  ...elevatorsShots,
  ...contractsShots,
  ...projectsShots,
  ...purchaseRequestsShots,
  ...phoneShots,
  ...overviewShots,
  ...notificationsShots,
  ...profileShots,
  ...filesShots,
  ...mailShots,
  ...mapShots,
  ...companiesShots,
  ...registerImportShots,
  ...contractFilesShots,
  ...registerChangesShots,
  ...servicingRosterShots,
  ...installationRosterShots,
  ...installationQueriesShots,
  ...installationMaterialsShots,
  ...projectTasksShots,
  ...usersShots,
  ...rolesShots,
  ...adminAuditShots,
  ...backupsShots,
  ...adminSettingsShots,
  ...adminTelegramShots,
  ...sharedInboxesShots,
  ...emailSignaturesShots,
  ...notificationTemplatesShots,
  ...printersShots,
  ...assistantShots,
  ...secretaryShots,
  ...smsShots,
  ...companyRegisterShots,
  ...bankSettingsShots,
  ...billingSettingsShots,
  ...efacturaShots,
  ...billingMilestonesShots,
  ...salesShots,
  ...salesApprovalsShots,
  ...salesContractsShots,
  ...opportunityShots,
  ...suppliersShots,
  ...savingsShots,
  ...tendersShots,
  ...tenderSettingsShots,
  ...phoneScanShots,
];
