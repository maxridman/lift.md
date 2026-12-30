import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import { redirect } from "@/i18n/navigation";
import { pushPublicKey } from "@/composition";
import { currentRates } from "@/modules/currency";
import { currentActor, getOwnImage, getOwnSince, getPreferences } from "@/modules/identity";
import { whatsNew } from "@/modules/news";
import { logger } from "@/platform/logger";
import { WhatsNewDialog } from "@/modules/news/ui/whats-new-dialog";
import { listMyNotifications } from "@/modules/notifications";
import { getDb } from "@/platform/db";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { decodeShellPrefs, SHELL_PREFS_COOKIE } from "@/platform/prefs";

import { AppFrame } from "./_components/app-frame";
import { ownRoleLabel } from "./_lib/role-labels";
import { markNewsReadAction } from "./news/actions";
import { releaseView } from "./news/_lib";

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
  const [stored, notifications, release, rates, image] = await Promise.all([
    getPreferences(getDb(), actor),
    listMyNotifications(getDb(), actor, { limit: 20, unreadOnly: true }),
    // "What's new" once after an update (ADR-100), not for people who joined since.
    // Optional: a failure here never takes the signed-in shell down.
    can(actor, "news.read") && can(actor, "identity.self.manage")
      ? getOwnSince(getDb(), actor)
          .then((since) => whatsNew(getDb(), actor, { since }))
          .catch((error: unknown) => {
            logger().warn({ err: error }, "whats-new: skipped");
            return null;
          })
      : Promise.resolve(null),
    // Optional too: the top bar does without rates rather than fail.
    can(actor, "currency.read")
      ? currentRates(getDb(), actor).catch((error: unknown) => {
          logger().warn({ err: error }, "exchange rates: skipped");
          return null;
        })
      : null,
    can(actor, "identity.self.manage") ? getOwnImage(getDb(), actor) : null,
  ]);
  const fresh = release ? await releaseView(actor, release, false, [], () => "", locale) : null;
  const prefs = stored.shell ?? decodeShellPrefs((await cookies()).get(SHELL_PREFS_COOKIE)?.value);
  return (
    <AppFrame
      user={{
        name: actor.name ?? "",
        email: actor.email,
        image: image ?? undefined,
        role: actor.role,
        roleLabel: await ownRoleLabel(actor, locale),
      }}
      permissions={[...actor.permissions]}
      prefs={prefs}
      stored={stored}
      notifications={notifications}
      rates={rates}
      pushKey={pushPublicKey()}
    >
      {children}
      {fresh ? <WhatsNewDialog release={fresh} markRead={markNewsReadAction} /> : null}
    </AppFrame>
  );
}
