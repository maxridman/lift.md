import type { ReactNode } from "react";

import { pushPublicKey } from "@/composition";
import { PushSync } from "@/modules/notifications/ui/push-sync";

import { TelegramBridge } from "./_field/telegram-bridge";

/** Field pages (phone): the Telegram Mini App bridge joins them when opened from Telegram. */
export default function FieldPagesLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <TelegramBridge />
      <PushSync publicKey={pushPublicKey()} />
      {children}
    </>
  );
}
