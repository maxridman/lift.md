import {
  Building,
  DatabaseBackup,
  KeyRound,
  Landmark,
  Megaphone,
  Phone,
  MessageSquareText,
  Percent,
  Printer,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Tags,
  type LucideIcon,
} from "lucide-react";

import type { PermissionCode } from "@/platform/actor";

/**
 * Every settings page, grouped as the Settings page shows them (Max
 * 2026-12-19, ADR-067 amended): the menu has one "Settings" link that stands
 * for all of them. Routes and permissions are unchanged; each page still
 * checks its own permission on the server.
 */
export type SettingsLink = {
  id: string;
  /** Key in the `nav` messages. */
  labelKey: string;
  href: string;
  icon: LucideIcon;
  /** Shown when the user holds any of them. */
  permission: readonly PermissionCode[];
};

export type SettingsGroup = {
  id: string;
  /** Key in the `nav` messages. */
  labelKey: string;
  links: readonly SettingsLink[];
};

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    id: "billing",
    labelKey: "groupBilling",
    links: [
      {
        id: "company",
        labelKey: "companyDetails",
        href: "/billing/settings/company",
        icon: Building,
        permission: ["billing.read"],
      },
      {
        id: "efactura",
        labelKey: "efactura",
        href: "/billing/settings/efactura",
        icon: KeyRound,
        permission: ["admin.integrations.manage"],
      },
      {
        id: "receivable-types",
        labelKey: "receivableTypes",
        href: "/billing/settings/receivable-types",
        icon: Tags,
        permission: ["billing.read", "billing.receivable_type.manage"],
      },
      {
        id: "vat-rules",
        labelKey: "vatRules",
        href: "/billing/settings/vat",
        icon: Percent,
        permission: ["billing.read"],
      },
    ],
  },
  {
    id: "bank",
    labelKey: "groupBank",
    links: [
      {
        id: "bank-accounts",
        labelKey: "bankAccounts",
        href: "/bank/settings/accounts",
        icon: Landmark,
        permission: ["bank.read"],
      },
      {
        id: "bank-categories",
        labelKey: "bankRules",
        href: "/bank/settings/categories",
        icon: Tags,
        permission: ["bank.read"],
      },
    ],
  },
  {
    id: "payroll",
    labelKey: "groupPayroll",
    links: [
      {
        id: "payroll-settings",
        labelKey: "payrollBonus",
        href: "/payroll/settings",
        icon: SlidersHorizontal,
        permission: ["payroll.read"],
      },
    ],
  },
  {
    id: "tenders",
    labelKey: "tenders",
    links: [
      {
        id: "tender-settings",
        labelKey: "tenderRules",
        href: "/procurement/tenders/settings",
        icon: ScanSearch,
        permission: ["tenders.settings"],
      },
    ],
  },
  {
    id: "messages",
    labelKey: "settingsMessages",
    links: [
      {
        id: "notification-templates",
        labelKey: "notificationTemplates",
        href: "/admin/notification-templates",
        icon: Megaphone,
        permission: ["notifications.template.manage", "notifications.client.send"],
      },
      {
        id: "printers",
        labelKey: "printers",
        href: "/admin/printers",
        icon: Printer,
        permission: ["printing.printers.manage"],
      },
      {
        id: "sms",
        labelKey: "sms",
        href: "/admin/sms",
        icon: MessageSquareText,
        permission: ["admin.integrations.manage"],
      },
    ],
  },
  {
    id: "system",
    labelKey: "groupSystem",
    links: [
      {
        id: "assistant",
        labelKey: "assistant",
        href: "/admin/assistant",
        icon: Sparkles,
        permission: ["assistant.manage"],
      },
      {
        id: "secretary",
        labelKey: "secretary",
        href: "/admin/secretary",
        icon: Phone,
        permission: ["secretary.manage"],
      },
      {
        id: "backups",
        labelKey: "backups",
        href: "/admin/backups",
        icon: DatabaseBackup,
        permission: ["backups.download"],
      },
    ],
  },
];

const ALL_LINKS = SETTINGS_GROUPS.flatMap((group) => group.links);

/** Holding any of these shows the Settings menu link and page. */
export const SETTINGS_PERMISSIONS: readonly PermissionCode[] = [
  ...new Set(ALL_LINKS.flatMap((link) => link.permission)),
];

/** The settings pages' paths, which highlight the Settings menu link. */
export const SETTINGS_PATHS: readonly string[] = ALL_LINKS.map((link) => link.href);

/** The groups with only the links the user may open; empty groups are dropped. */
export function visibleSettings(allowed: (permission: PermissionCode) => boolean): SettingsGroup[] {
  return SETTINGS_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) => link.permission.some(allowed)),
  })).filter((group) => group.links.length > 0);
}
