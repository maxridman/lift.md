"use client";

import { useEffect } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { brand } from "@/ui/brand";

import { inTelegram, loadTelegram } from "./telegram";

/**
 * Inside Telegram (ADR-066): tells Telegram the page is ready, opens it full
 * height, colours its header like ours, and shows Telegram's own back button
 * on every field page but the home. Outside Telegram it does nothing.
 */
export function TelegramBridge() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!inTelegram()) return;
    let back: (() => void) | undefined;
    let cancelled = false;
    void loadTelegram().then((app) => {
      if (!app || cancelled) return;
      app.ready();
      app.expand();
      app.setHeaderColor?.(brand.chromeHex);
      if (pathname === "/m") {
        app.BackButton.hide();
        return;
      }
      back = () => {
        if (window.history.length > 1) router.back();
        else router.push("/m");
      };
      app.BackButton.onClick(back);
      app.BackButton.show();
    });
    return () => {
      cancelled = true;
      const app = window.Telegram?.WebApp;
      if (app && back) app.BackButton.offClick(back);
    };
  }, [pathname, router]);

  return null;
}
