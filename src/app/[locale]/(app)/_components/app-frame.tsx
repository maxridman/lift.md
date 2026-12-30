"use client";

import {
  ArrowRightLeft,
  ArrowUpDown,
  MapPinned,
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  HardHat,
  Settings,
  Signature,
  Wrench,
  DatabaseZap,
  Building2,
  CalendarDays,
  CircleHelp,
  Lightbulb,
  Newspaper,
  ClipboardList,
  Construction,
  CalendarRange,
  FileCheck,
  FilePen,
  FileText,
  FileUp,
  FolderKanban,
  FolderOpen,
  HandCoins,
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
  PiggyBank,
  Users,
  Wallet,
  ArrowLeftRight,
  PackageSearch,
  Truck,
  Handshake,
  Stamp,
  FileSignature,
  Milestone,
  BadgeDollarSign,
  IdCard,
  ScrollText,
  SlidersHorizontal,
  SearchCheck,
  MessageSquareText,
  MessagesSquare,
  ListTodo,
  Sparkles,
  Phone,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import { AssistantDock } from "@/modules/assistant/ui/assistant-dock";
import type { CurrentRates } from "@/modules/currency";
import { RatesButton } from "@/modules/currency/ui/rates-button";
import { forgetGuide, GuideProvider } from "@/modules/help/ui/guide-provider";
import { HelpTabs, suggestHref } from "@/modules/help/ui/help-tabs";
import { usePreferencesSync } from "@/modules/identity/ui/use-preferences-sync";
import type { NotificationItem } from "@/modules/notifications";
import {
  markNotificationsReadAction,
  useBellItems,
  useLiveNotifications,
} from "@/modules/notifications/ui/bell";
import { forgetPush } from "@/modules/notifications/ui/push-browser";
import { PushSync } from "@/modules/notifications/ui/push-sync";
import { searchRegisterAction } from "@/modules/register/ui/search";
import { CallDock, preloadCall } from "@/modules/secretary/ui/call-dock";
import type { ShellPrefs, UserPreferences } from "@/platform/prefs";
import { usePathname } from "@/i18n/navigation";
import {
  activeItemHref,
  AppShell,
  filterNav,
  IconButton,
  flattenNav,
  type NavGroup,
  type SearchResult,
} from "@/ui";

import {
  askAssistantAction,
  assistantGuideAction,
  loadConversationAction,
  speakAnswerAction,
} from "../assistant/actions";
import {
  archiveHelpNoteAction,
  createHelpNoteAction,
  loadHelpForPageAction,
  loadHelpNotesAction,
  saveHelpNoteAction,
} from "../help/actions";
import { hangUpAction, joinCallAction, requestCallAction } from "../secretary/actions";
import { SETTINGS_PATHS, SETTINGS_PERMISSIONS } from "../_lib/settings-catalog";

/** Company notes under each help article (ADR-100 step 6). */
const HELP_NOTES = {
  load: loadHelpNotesAction,
  create: createHelpNoteAction,
  save: saveHelpNoteAction,
  archive: archiveHelpNoteAction,
};

/** The assistant's panel (ADR-105). */
const ASSISTANT = {
  ask: askAssistantAction,
  load: loadConversationAction,
  speak: speakAnswerAction,
  guide: assistantGuideAction,
};

/** A call to the voice secretary (ADR-123). */
const SECRETARY = { request: requestCallAction, join: joinCallAction, hangUp: hangUpAction };

/** The signed-in shell: navigation by permission (cosmetic; every page checks again). */

export function AppFrame({
  user,
  permissions,
  prefs,
  stored,
  notifications,
  rates,
  pushKey,
  children,
}: {
  user: { name: string; email?: string; image?: string; role: string; roleLabel: string };
  permissions: string[];
  prefs: ShellPrefs;
  stored: UserPreferences;
  notifications: { items: NotificationItem[]; unread: number };
  /** Today's exchange rates in the top bar (ADR-107). */
  rates: CurrentRates | null;
  /** The public key for push notifications (ADR-119), null when they are off. */
  pushKey: string | null;
  children: ReactNode;
}) {
  const t = useTranslations("nav");
  const ta = useTranslations("assistant");
  const tc = useTranslations("secretary.call");
  const locale = useLocale();
  const preferences = usePreferencesSync(stored);
  const inbox = useLiveNotifications(notifications);
  const bellItems = useBellItems(inbox.items);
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
            // CRM versions and company news (ADR-100).
            id: "news",
            label: t("news"),
            href: "/news",
            icon: Newspaper,
            permission: "news.read",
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
            // One window for My Files and Shared Files, as tabs (Max 2026-12-20).
            id: "files",
            label: t("files"),
            href: "/files",
            icon: FolderOpen,
            permission: ["files.private", "files.private.read_all", "files.shared", "files.manage"],
          },
          {
            // The help centre (ADR-100); every window also has its own Help tab.
            id: "help",
            label: t("help"),
            href: "/help",
            icon: CircleHelp,
            permission: "help.read",
          },
          {
            id: "currency",
            label: t("currency"),
            href: "/currency",
            icon: ArrowRightLeft,
            permission: "currency.read",
          },
          {
            // Improvement requests (ADR-100 part C): anyone sends and supports them.
            id: "suggestions",
            label: t("suggestions"),
            href: "/suggestions",
            icon: Lightbulb,
            permission: "suggestions.submit",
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
            permission: ["register.import", "register.contract.files"],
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
            id: "act-edits",
            label: t("actApprovals"),
            href: "/servicing/act-edits",
            icon: FileCheck,
            permission: "billing.act_edit.approve",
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
            id: "billing-acts",
            label: t("editActs"),
            href: "/billing/acts",
            icon: FilePen,
            permission: "billing.act_edit.write",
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
            id: "savings",
            label: t("savings"),
            href: "/procurement/savings",
            icon: PiggyBank,
            permission: "procurement.quote.read",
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
            label: t("usersAndRoles"),
            href: "/admin/users",
            icon: Users,
            permission: ["identity.user.manage", "identity.role.manage"],
            matches: ["/admin/roles"],
          },
          {
            id: "telegram",
            label: t("telegram"),
            href: "/admin/telegram",
            icon: MessagesSquare,
            permission: ["telegram.chats.manage", "telegram.users.read"],
          },
          {
            id: "shared-inboxes",
            label: t("sharedInboxes"),
            href: "/admin/mail",
            icon: Inbox,
            permission: "mail.inbox.manage",
          },
          {
            id: "email-signatures",
            label: t("emailSignatures"),
            href: "/admin/mail/signatures",
            icon: Signature,
            permission: "mail.signature.manage",
          },
          {
            id: "company-register",
            label: t("companyRegister"),
            href: "/admin/company-register",
            icon: DatabaseZap,
            permission: "companydir.sync",
          },
          {
            id: "audit",
            label: t("auditLog"),
            href: "/admin/audit",
            icon: ScrollText,
            permission: "audit.read",
          },
          {
            // The Global Admin's window for improvement requests (ADR-100 part C).
            id: "admin-suggestions",
            label: t("manageSuggestions"),
            href: "/admin/suggestions",
            icon: Lightbulb,
            permission: "suggestions.manage",
          },
          {
            id: "settings",
            label: settings,
            href: "/admin/settings",
            icon: SlidersHorizontal,
            permission: SETTINGS_PERMISSIONS,
            matches: SETTINGS_PATHS,
          },
        ],
      },
    ];
  }, [t]);
  const pathname = usePathname();
  // The window's own tab beside Help is named like its menu item (ADR-100).
  const windowLabel = useMemo(() => {
    const items = flattenNav(filterNav(nav, (p) => permissions.includes(p)));
    const href = activeItemHref(items, pathname);
    return items.find((i) => i.href === href)?.label;
  }, [nav, permissions, pathname]);
  const canSuggest = permissions.includes("suggestions.submit");
  const canAsk = permissions.includes("assistant.use") && permissions.includes("help.read");
  const [asking, setAsking] = useState(false);
  const askButton = useRef<HTMLButtonElement>(null);
  const closeAssistant = useCallback(() => {
    setAsking(false);
    askButton.current?.focus();
  }, []);
  const canCall = permissions.includes("secretary.call");
  const [calling, setCalling] = useState(false);
  const callButton = useRef<HTMLButtonElement>(null);
  const closeCall = useCallback(() => {
    setCalling(false);
    // The button is switched off during a call; it takes the focus once it is on again.
    requestAnimationFrame(() => callButton.current?.focus());
  }, []);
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
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        roleLabel: user.roleLabel,
      }}
      permissions={permissions}
      initialPrefs={prefs}
      preferences={preferences}
      onSearch={canSearch ? onSearch : undefined}
      notifications={{
        items: bellItems,
        unreadCount: inbox.unread,
        onMarkAllRead: () => void markNotificationsReadAction({}),
        // Opening a notice marks it read; the bell lists unread ones only (Max 2026-12-19).
        onOpen: inbox.open,
        allHref: "/notifications",
      }}
      topBarSlot={
        <>
          {rates ? <RatesButton rates={rates} /> : null}
          {canCall ? (
            <IconButton
              ref={callButton}
              label={tc("open")}
              aria-expanded={calling}
              disabled={calling}
              onPointerDown={preloadCall}
              onClick={() => {
                // They stand in the same place.
                setAsking(false);
                setCalling(true);
              }}
              data-testid="secretary-open"
            >
              <Phone />
            </IconButton>
          ) : null}
          {canAsk ? (
            <IconButton
              ref={askButton}
              label={ta("title")}
              aria-expanded={asking}
              disabled={calling}
              onClick={() => (asking ? closeAssistant() : setAsking(true))}
              data-testid="assistant-open"
              className="assistant-pulse"
            >
              <Sparkles />
            </IconButton>
          ) : null}
        </>
      }
      onSignOut={async () => {
        // The next person on this computer may not see the same guides.
        forgetGuide();
        // The server forgets this session's device by itself; this is the browser's half.
        await forgetPush();
        await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" }).catch(
          () => undefined,
        );
        window.location.assign(`/${locale}/login`);
      }}
    >
      <PushSync publicKey={pushKey} unread={inbox.unread} />
      <GuideProvider>
        <HelpTabs
          windowLabel={windowLabel}
          load={loadHelpForPageAction}
          canSuggest={canSuggest}
          notes={HELP_NOTES}
        >
          {children}
        </HelpTabs>
        {canAsk && asking ? (
          <AssistantDock
            actions={ASSISTANT}
            onClose={closeAssistant}
            suggestHref={canSuggest ? (path) => suggestHref(path, windowLabel) : undefined}
          />
        ) : null}
        {canCall && calling ? <CallDock actions={SECRETARY} onClose={closeCall} /> : null}
      </GuideProvider>
    </AppShell>
  );
}
