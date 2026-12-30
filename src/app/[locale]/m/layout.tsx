import { headers } from "next/headers";
import type { ReactNode } from "react";

import { pushPublicKey } from "@/composition";
import { currentActor } from "@/modules/identity";
import { listMyNotifications } from "@/modules/notifications";
import { PushSync } from "@/modules/notifications/ui/push-sync";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NavigationBar, NavigationWindow, PendingNavigationProvider } from "@/ui";

import { TelegramBridge } from "./_field/telegram-bridge";

/** Field pages (phone): the Telegram Mini App bridge joins them when opened from Telegram. */
export default async function FieldPagesLayout({ children }: { children: ReactNode }) {
  const pushKey = pushPublicKey();
  const actor = pushKey ? await currentActor(await headers(), newId()) : null;
  // For the count on the app's icon; the field pages have no bell.
  const inbox =
    actor?.kind === "user"
      ? await listMyNotifications(getDb(), actor, { limit: 1, unreadOnly: true })
      : null;
  return (
    <PendingNavigationProvider>
      <TelegramBridge />
      {inbox ? <PushSync publicKey={pushKey} unread={inbox.unread} /> : null}
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-40 pt-safe">
        <NavigationBar />
      </div>
      <NavigationWindow fullScreen />
    </PendingNavigationProvider>
  );
}
