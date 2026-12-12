"use client";

import { LayoutDashboard, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, type ReactNode } from "react";

import { usePreferencesSync } from "@/modules/identity/ui/use-preferences-sync";
import type { ShellPrefs, UserPreferences } from "@/platform/prefs";
import { AppShell, type NavGroup } from "@/ui";

/** The signed-in shell: navigation by permission (cosmetic; every page checks again). */
export function AppFrame({
  user,
  permissions,
  prefs,
  stored,
  children,
}: {
  user: { name: string; email?: string; role: string };
  permissions: string[];
  prefs: ShellPrefs;
  stored: UserPreferences;
  children: ReactNode;
}) {
  const t = useTranslations("nav");
  const tr = useTranslations("roles");
  const locale = useLocale();
  const preferences = usePreferencesSync(stored);
  const nav = useMemo<NavGroup[]>(
    () => [
      {
        id: "overview",
        label: t("groupOverview"),
        items: [{ id: "home", label: t("home"), href: "/", icon: LayoutDashboard }],
      },
      {
        id: "admin",
        label: t("groupAdmin"),
        items: [
          {
            id: "users",
            label: t("users"),
            href: "/admin/users",
            icon: Users,
            permission: "identity.user.manage",
          },
        ],
      },
    ],
    [t],
  );
  return (
    <AppShell
      nav={nav}
      user={{ name: user.name, email: user.email, roleLabel: tr(user.role) }}
      permissions={permissions}
      initialPrefs={prefs}
      preferences={preferences}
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
