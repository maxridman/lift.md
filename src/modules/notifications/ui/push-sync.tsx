"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";

import { syncPush } from "./push-browser";
import { pushChanged } from "./use-push";

/**
 * Keeps this browser's pushes right (ADR-119), on every signed-in page: once
 * per full page load, and shows the unread count on the installed app's icon.
 */
export function PushSync({ publicKey, unread }: { publicKey: string | null; unread: number }) {
  const locale = useLocale();
  useEffect(() => {
    if (!publicKey) return;
    void syncPush(publicKey, locale)
      .then(pushChanged)
      .catch(() => undefined);
  }, [publicKey, locale]);
  useEffect(() => {
    if (!publicKey || !("setAppBadge" in navigator)) return;
    void (unread > 0 ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(
      () => undefined,
    );
  }, [publicKey, unread]);
  return null;
}
