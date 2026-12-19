"use client";

import {
  ArrowUpDown,
  MapPinned,
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  HardHat,
  Settings,
  Wrench,
  DatabaseBackup,
  DatabaseZap,
  Building,
  Building2,
  CalendarDays,
  ClipboardList,
  Construction,
  CalendarRange,
  FileText,
  FileUp,
  FolderKanban,
  FolderLock,
  FolderOpen,
  HandCoins,
  KeyRound,
  Gavel,
  Landmark,
  Gauge,
  Inbox,
  Mail,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  Package,
  PauseCircle,
  Percent,
  ShieldCheck,
  Users,
  Wallet,
  ArrowLeftRight,
  Tags,
  PackageSearch,
  Truck,
  Handshake,
  Stamp,
  FileSignature,
  Milestone,
  BadgeDollarSign,
  IdCard,
  SlidersHorizontal,
  SearchCheck,
  MessageSquareText,
  Megaphone,
  Printer,
  MessagesSquare,
  UserCheck,
  ListTodo,
  ScanSearch,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, type ReactNode } from "react";

import { usePreferencesSync } from "@/modules/identity/ui/use-preferences-sync";
import type { NotificationItem } from "@/modules/notifications";
import { markNotificationsReadAction, useBellItems } from "@/modules/notifications/ui/bell";
import { searchRegisterAction } from "@/modules/register/ui/search";
import type { ShellPrefs, UserPreferences } from "@/platform/prefs";
import { AppShell, type NavGroup, type SearchResult } from "@/ui";

/** The signed-in shell: navigation by permission (cosmetic; every page checks again). */
export function AppFrame({
  user,
  permissions,
  prefs,
  stored,
  notifications,
  children,
}: {
  user: { name: string; email?: string; role: string; roleLabel: string };
  permissions: string[];
  prefs: ShellPrefs;
  stored: UserPreferences;
  notifications: { items: NotificationItem[]; unread: number };
  children: ReactNode;
}) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const preferences = usePreferencesSync(stored);
  const bellItems = useBellItems(notifications.items);
  const nav = useMemo<NavGroup[]>(() => {
    const billing = t("groupBilling");
    const bank = t("groupBank");
    const payroll = t("groupPayroll");
    const procurement = t("groupProcurement");
    const settings = t("groupSettings");
    return [
      {
        id: "overview",
        label: t("groupOverview"),
        // Home or Overview is the row itself; Tasks, Mail and Files fold under it (Max, 2026-12-14).
        lead: true,
        items: [
          {
            id: "home",
            label: t("home"),
            href: "/",
            icon: LayoutDashboard,
            // The overview is their home: "/" redirects there.
            hiddenWith: "reporting.overview.read",
          },
          {
            id: "management-overview",
            label: t("managementOverview"),
            href: "/overview",
            icon: Gauge,
            permission: "reporting.overview.read",
          },
          {
            id: "tasks",
            label: t("tasks"),
            href: "/tasks",
            icon: ListTodo,
            permission: "tasks.work",
          },
          {
            id: "mail",
            label: t("mail"),
            href: "/mail",
            icon: Mail,
            permission: ["mail.connect", "mail.inbox.read"],
          },
          {
            id: "files-my",
            label: t("myFiles"),
            href: "/files/my",
            icon: FolderLock,
            permission: "files.private",
          },
          {
            id: "files-shared",
            label: t("sharedFiles"),
            href: "/files/shared",
            icon: FolderOpen,
            permission: ["files.shared", "files.manage"],
          },
        ],
      },
      {
        id: "register",
        label: t("groupRegister"),
        icon: BookOpen,
        items: [
          {
            id: "clients",
            label: t("clients"),
            href: "/register/clients",
            icon: Building2,
            permission: "register.read",
          },
          {
            id: "company-search",
            label: t("companySearch"),
            href: "/register/companies",
            icon: SearchCheck,
            permission: "companydir.read",
          },
          {
            id: "elevators",
            label: t("elevators"),
            href: "/register/elevators",
            icon: ArrowUpDown,
            permission: "register.read",
          },
          {
            id: "map",
            label: t("map"),
            href: "/register/map",
            icon: MapPinned,
            permission: "register.map.read",
          },
          {
            id: "import",
            label: t("import"),
            href: "/register/import",
            icon: FileUp,
            permission: "register.import",
          },
          {
            id: "register-changes",
            label: t("registerChanges"),
            href: "/register/changes",
            icon: Landmark,
            permission: "companydir.watch",
          },
        ],
      },
      {
        id: "servicing",
        label: t("groupServicing"),
        icon: Wrench,
        items: [
          {
            id: "elevator-board",
            label: t("elevatorBoard"),
            href: "/servicing/board",
            icon: LayoutGrid,
            permission: "servicing.read",
          },
          {
            id: "idle-periods",
            label: t("idlePeriods"),
            href: "/servicing/idle-periods",
            icon: PauseCircle,
            permission: "servicing.read",
          },
          {
            id: "parts",
            label: t("parts"),
            href: "/servicing/parts",
            icon: Package,
            permission: "servicing.read",
          },
          {
            id: "maintenance-queries",
            label: t("maintenanceQueries"),
            href: "/servicing/queries",
            icon: MessageSquareText,
            permission: "telegram.review.maintenance",
          },
          {
            id: "maintenance-roster",
            label: t("maintenanceRoster"),
            href: "/servicing/roster",
            icon: CalendarDays,
            permission: ["roster.read", "roster.maintenance.manage", "roster.maintenance.member"],
          },
        ],
      },
      {
        // CRM revision 2 PR G (ADR-084): the installation team's pages, apart from Projects.
        id: "installation",
        label: t("groupInstallation"),
        icon: Construction,
        items: [
          {
            id: "installation-roster",
            label: t("installationRoster"),
            href: "/projects/roster",
            icon: CalendarDays,
            permission: ["roster.read", "roster.installation.manage", "roster.installation.member"],
          },
          {
            id: "material-requests",
            label: t("materialRequests"),
            href: "/installation/materials",
            icon: ClipboardList,
            permission: "procurement.read",
          },
          {
            id: "installation-queries",
            label: t("installationQueries"),
            href: "/projects/queries",
            icon: MessageSquareText,
            permission: "telegram.review.installation",
          },
        ],
      },
      {
        id: "finance",
        label: t("groupFinance"),
        icon: Banknote,
        items: [
          {
            id: "billing-periods",
            label: t("billingPeriods"),
            href: "/billing/periods",
            icon: CalendarRange,
            permission: "billing.read",
            subgroup: billing,
          },
          {
            id: "billing-payments",
            label: t("payments"),
            href: "/billing/payments",
            icon: HandCoins,
            permission: "billing.read",
            subgroup: billing,
          },
          {
            id: "billing-receivables",
            label: t("receivables"),
            href: "/billing/receivables",
            icon: Wallet,
            permission: ["billing.read", "billing.receivables.read"],
            subgroup: billing,
          },
          {
            id: "billing-milestones",
            label: t("milestones"),
            href: "/billing/milestones",
            icon: Milestone,
            permission: "sales.contract.read",
            subgroup: billing,
          },
          {
            id: "bank-queue",
            label: t("bankQueue"),
            href: "/bank/transactions",
            icon: ArrowLeftRight,
            permission: "bank.read",
            subgroup: bank,
          },
          {
            id: "bank-imports",
            label: t("bankImports"),
            href: "/bank/imports",
            icon: FileText,
            permission: "bank.read",
            subgroup: bank,
          },
          {
            id: "payroll-months",
            label: t("payrollMonths"),
            href: "/payroll",
            icon: BadgeDollarSign,
            permission: "payroll.read",
            subgroup: payroll,
          },
          {
            id: "payroll-employees",
            label: t("payrollEmployees"),
            href: "/payroll/employees",
            icon: IdCard,
            permission: "payroll.read",
            subgroup: payroll,
          },
        ],
      },
      {
        id: "sales",
        label: t("groupSales"),
        icon: BriefcaseBusiness,
        items: [
          {
            id: "sales-board",
            label: t("salesBoard"),
            href: "/sales",
            icon: Handshake,
            permission: "sales.read",
          },
          {
            id: "sales-approvals",
            label: t("salesApprovals"),
            href: "/sales/approvals",
            icon: Stamp,
            permission: "sales.offer.approve",
          },
          {
            id: "sales-contracts",
            label: t("salesContracts"),
            href: "/sales/contracts",
            icon: FileSignature,
            permission: "sales.contract.read",
          },
        ],
      },
      {
        id: "projects",
        label: t("groupProjects"),
        icon: HardHat,
        items: [
          {
            id: "projects",
            label: t("projects"),
            href: "/projects",
            icon: FolderKanban,
            permission: "projects.read",
          },
          {
            id: "my-tasks",
            label: t("myTasks"),
            href: "/tasks?f.source=project",
            icon: ListChecks,
            permission: "projects.task.work",
          },
          {
            id: "purchase-requests",
            label: t("purchaseRequests"),
            href: "/procurement/requests",
            icon: PackageSearch,
            permission: "procurement.read",
            subgroup: procurement,
          },
          {
            id: "suppliers",
            label: t("suppliers"),
            href: "/procurement/suppliers",
            icon: Truck,
            permission: "procurement.read",
            subgroup: procurement,
          },
          {
            id: "tenders",
            label: t("tenders"),
            href: "/procurement/tenders",
            icon: Gavel,
            permission: "tenders.read",
            subgroup: procurement,
          },
        ],
      },
      {
        id: "admin",
        label: t("groupAdmin"),
        icon: Settings,
        items: [
          {
            id: "users",
            label: t("users"),
            href: "/admin/users",
            icon: Users,
            permission: "identity.user.manage",
          },
          {
            id: "roles",
            label: t("roles"),
            href: "/admin/roles",
            icon: ShieldCheck,
            permission: "identity.role.manage",
          },
          {
            id: "shared-inboxes",
            label: t("sharedInboxes"),
            href: "/admin/mail",
            icon: Inbox,
            permission: "mail.inbox.manage",
          },
          {
            id: "backups",
            label: t("backups"),
            href: "/admin/backups",
            icon: DatabaseBackup,
            permission: "backups.download",
          },
          {
            id: "company-register",
            label: t("companyRegister"),
            href: "/admin/company-register",
            icon: DatabaseZap,
            permission: "companydir.sync",
          },
          {
            id: "telegram-groups",
            label: t("telegramGroups"),
            href: "/admin/telegram",
            icon: MessagesSquare,
            permission: "telegram.chats.manage",
          },
          {
            id: "telegram-users",
            label: t("telegramUsers"),
            href: "/admin/telegram/users",
            icon: UserCheck,
            permission: "telegram.users.read",
          },
          {
            id: "vat-rules",
            label: t("vatRules"),
            href: "/billing/settings/vat",
            icon: Percent,
            permission: "billing.read",
            subgroup: settings,
          },
          {
            id: "receivable-types",
            label: t("receivableTypes"),
            href: "/billing/settings/receivable-types",
            icon: Tags,
            permission: ["billing.read", "billing.receivable_type.manage"],
            subgroup: settings,
          },
          {
            id: "company",
            label: t("companyDetails"),
            href: "/billing/settings/company",
            icon: Building,
            permission: "billing.read",
            subgroup: settings,
          },
          {
            id: "efactura",
            label: t("efactura"),
            href: "/billing/settings/efactura",
            icon: KeyRound,
            permission: "admin.integrations.manage",
            subgroup: settings,
          },
          {
            id: "sms",
            label: t("sms"),
            href: "/admin/sms",
            icon: MessageSquareText,
            permission: "admin.integrations.manage",
            subgroup: settings,
          },
          {
            id: "notification-templates",
            label: t("notificationTemplates"),
            href: "/admin/notification-templates",
            icon: Megaphone,
            permission: ["notifications.template.manage", "notifications.client.send"],
            subgroup: settings,
          },
          {
            id: "printers",
            label: t("printers"),
            href: "/admin/printers",
            icon: Printer,
            permission: "printing.printers.manage",
            subgroup: settings,
          },
          {
            id: "bank-accounts",
            label: t("bankAccounts"),
            href: "/bank/settings/accounts",
            icon: Landmark,
            permission: "bank.read",
            subgroup: settings,
          },
          {
            id: "bank-categories",
            label: t("bankRules"),
            href: "/bank/settings/categories",
            icon: Tags,
            permission: "bank.read",
            subgroup: settings,
          },
          {
            id: "payroll-settings",
            label: t("payrollBonus"),
            href: "/payroll/settings",
            icon: SlidersHorizontal,
            permission: "payroll.read",
            subgroup: settings,
          },
          {
            id: "tender-settings",
            label: t("tenderSettings"),
            href: "/procurement/tenders/settings",
            icon: ScanSearch,
            permission: "tenders.settings",
            subgroup: settings,
          },
        ],
      },
    ];
  }, [t]);
  const canSearch = permissions.includes("register.read");
  const onSearch = useCallback(
    async (q: string): Promise<SearchResult[]> => {
      const result = await searchRegisterAction({ q });
      if (!result.ok) return [];
      return result.data.map((h) => ({
        id: `${h.kind}:${h.id}`,
        label: h.label,
        hint: h.hint || undefined,
        group: t(h.kind === "client" ? "clients" : "elevators"),
        href: `/register/${h.kind === "client" ? "clients" : "elevators"}/${h.id}`,
      }));
    },
    [t],
  );
  return (
    <AppShell
      nav={nav}
      user={{ name: user.name, email: user.email, roleLabel: user.roleLabel }}
      permissions={permissions}
      initialPrefs={prefs}
      preferences={preferences}
      onSearch={canSearch ? onSearch : undefined}
      notifications={{
        items: bellItems,
        unreadCount: notifications.unread,
        onMarkAllRead: () => void markNotificationsReadAction({}),
      }}
      onSignOut={async () => {
        await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" }).catch(
          () => undefined,
        );
        window.location.assign(`/${locale}/login`);
      }}
    >
      {children}
    </AppShell>
  );
}
