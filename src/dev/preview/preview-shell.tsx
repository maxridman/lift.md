"use client";
import {
  Building2,
  ClipboardList,
  Component,
  FormInput,
  LayoutDashboard,
  Smartphone,
  Wallet,
  Wrench,
  ArrowUpDown,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, type ReactNode } from "react";
import { AppShell, Select, type NavGroup } from "@/ui";
import type { ShellPrefs } from "@/platform/prefs";
import { previewMarker } from "./marker";
import { PREVIEW_ROLE_COOKIE, PREVIEW_ROLES, PREVIEW_USERS, type PreviewRole } from "./roles";

export { previewMarker };

export const PREVIEW_BASE = "/ui-preview";
export const screenHref = (path: string) => `${PREVIEW_BASE}/screens/${path}`;

/** The M0 review screens show every section open, as approved. */
const PREVIEW_OPEN_SECTIONS = ["overview", "register", "operations", "preview"] as const;

export function usePreviewNav(): NavGroup[] {
  const t = useTranslations("preview.nav");
  return useMemo(
    () => [
      {
        id: "overview",
        label: t("groupOverview"),
        items: [
          {
            id: "dashboard",
            label: t("dashboard"),
            href: screenHref("dashboard"),
            icon: LayoutDashboard,
          },
        ],
      },
      {
        id: "register",
        label: t("groupRegister"),
        items: [
          {
            id: "clients",
            label: t("clients"),
            href: screenHref("clients"),
            icon: Building2,
            permission: "register.read",
          },
          {
            id: "elevators",
            label: t("elevators"),
            href: screenHref("elevators"),
            icon: ArrowUpDown,
            permission: "register.read",
          },
        ],
      },
      {
        id: "operations",
        label: t("groupOperations"),
        items: [
          {
            id: "servicing",
            label: t("servicing"),
            href: screenHref("servicing"),
            icon: Wrench,
            permission: "servicing.read",
          },
          {
            id: "finance",
            label: t("finance"),
            href: screenHref("finance"),
            icon: Wallet,
            permission: "billing.read",
          },
        ],
      },
      {
        id: "preview",
        label: t("groupPreview"),
        items: [
          { id: "forms", label: t("forms"), href: screenHref("forms"), icon: FormInput },
          { id: "field", label: t("field"), href: screenHref("field-elevator"), icon: Smartphone },
          { id: "showcase", label: t("showcase"), href: PREVIEW_BASE, icon: Component },
          {
            id: "checklist",
            label: t("states"),
            href: `${screenHref("elevators")}?simulate=error`,
            icon: ClipboardList,
          },
        ],
      },
    ],
    [t],
  );
}

function RoleSwitcher({ role }: { role: PreviewRole }) {
  const t = useTranslations("preview.roles");
  const router = useRouter();
  return (
    <div className="flex items-center gap-2 max-sm:hidden">
      <span className="rounded-sm bg-warning-subtle px-1.5 text-secondary font-medium text-warning">
        {t("devBadge")}
      </span>
      <Select
        size="sm"
        aria-label={t("label")}
        className="w-56"
        value={role}
        options={PREVIEW_ROLES.map((r) => ({ value: r, label: t(r) }))}
        onChange={(v) => {
          if (!v) return;
          document.cookie = `${PREVIEW_ROLE_COOKIE}=${v}; Path=/; Max-Age=2592000; SameSite=Lax`;
          router.refresh();
        }}
      />
    </div>
  );
}

export function PreviewShell({
  role,
  permissions,
  prefs,
  children,
}: {
  role: PreviewRole;
  permissions: string[];
  prefs: ShellPrefs;
  children: ReactNode;
}) {
  const t = useTranslations("preview");
  const nav = usePreviewNav();
  const user = PREVIEW_USERS[role];
  return (
    <AppShell
      nav={nav}
      defaultOpenSections={PREVIEW_OPEN_SECTIONS}
      user={{ name: user.name, email: user.email, roleLabel: t(`roles.${role}`) }}
      permissions={permissions}
      initialPrefs={prefs}
      topBarSlot={<RoleSwitcher role={role} />}
      notifications={{
        unreadCount: 3,
        items: [
          {
            id: "n1",
            title: t("notifications.idle"),
            body: "CH-1203 · str. Ismail 86",
            time: t("notifications.minutesAgo", { n: 12 }),
            unread: true,
            href: screenHref("servicing"),
          },
          {
            id: "n2",
            title: t("notifications.efactura"),
            body: "LM-202611-004",
            time: t("notifications.hoursAgo", { n: 2 }),
            unread: true,
            href: screenHref("finance"),
          },
          {
            id: "n3",
            title: t("notifications.part"),
            body: "BL-1301 · Contactor LC1D25",
            time: t("notifications.hoursAgo", { n: 5 }),
            unread: true,
          },
          { id: "n4", title: t("notifications.import"), time: t("notifications.yesterday") },
        ],
      }}
    >
      {children}
    </AppShell>
  );
}
