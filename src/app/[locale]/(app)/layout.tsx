import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";
import { decodeShellPrefs, SHELL_PREFS_COOKIE } from "@/platform/prefs";

import { AppFrame } from "./_components/app-frame";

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
  const prefs = decodeShellPrefs((await cookies()).get(SHELL_PREFS_COOKIE)?.value);
  return (
    <AppFrame
      user={{ name: actor.name ?? "", email: actor.email, role: actor.role }}
      permissions={[...actor.permissions]}
      prefs={prefs}
    >
      {children}
    </AppFrame>
  );
}
