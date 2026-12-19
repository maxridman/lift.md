import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import { currentActor, getPreferences } from "@/modules/identity";
import { listMyNotifications } from "@/modules/notifications";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { decodeShellPrefs, SHELL_PREFS_COOKIE } from "@/platform/prefs";

import { AppFrame } from "./_components/app-frame";
import { ownRoleLabel } from "./_lib/role-labels";

/**
 * Every signed-in page. The actor is resolved on the server; without one the
 * user goes to the sign-in page (the proxy's cookie check is only a shortcut).
 */
export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") return redirect({ href: "/login", locale });
  // The user's stored preferences win; the cookie is the first-paint cache
  // for a user who has not changed the shell yet (docs/FRONTEND-ARCHITECTURE.md section 7).
  const [stored, notifications] = await Promise.all([
    getPreferences(getDb(), actor),
    listMyNotifications(getDb(), actor, { limit: 20, unreadOnly: true }),
  ]);
  const prefs = stored.shell ?? decodeShellPrefs((await cookies()).get(SHELL_PREFS_COOKIE)?.value);
  return (
    <AppFrame
      user={{
        name: actor.name ?? "",
        email: actor.email,
        role: actor.role,
        roleLabel: await ownRoleLabel(actor, locale),
      }}
      permissions={[...actor.permissions]}
      prefs={prefs}
      stored={stored}
      notifications={notifications}
    >
      {children}
    </AppFrame>
  );
}
