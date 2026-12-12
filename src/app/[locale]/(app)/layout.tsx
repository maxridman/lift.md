import { headers } from "next/headers";
import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";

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
  if (!actor) redirect({ href: "/login", locale });
  return children;
}
