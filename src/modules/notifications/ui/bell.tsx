"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import type { UiLocale } from "@/platform/dates";
import { DateText, type NotificationItem as BellItem } from "@/ui";

import { listMyNotificationsAction, markNotificationsReadAction } from "../actions";
import { describeNotice, type NoticeTranslate } from "../service/describe";
import type { NotificationItem } from "../service/inbox";

/*
 * The bell's data for the app frame (docs/FRONTEND-ARCHITECTURE.md): turns
 * stored notifications into translated rows with a link.
 */
export { markNotificationsReadAction } from "../actions";

/** How often an open page asks for new bell rows. */
const BELL_REFRESH_MS = 60_000;

type Inbox = { items: NotificationItem[]; unread: number };

/** The bell's unread rows, and what opening one does (it is read then, and leaves the bell). */
export interface LiveNotifications extends Inbox {
  open: (id: string) => void;
}

/**
 * The bell's rows, kept fresh (Max 2026-12-19: a new task showed in Telegram but
 * not in the bell): the layout's rows first, then a fresh read every minute while
 * the page is visible and whenever it becomes visible again.
 */
export function useLiveNotifications(initial: Inbox): LiveNotifications {
  const [inbox, setInbox] = useState(initial);
  const [seen, setSeen] = useState(initial);
  // A new server render (after "mark all as read") replaces the local copy.
  if (seen !== initial) {
    setSeen(initial);
    setInbox(initial);
  }
  useEffect(() => {
    let stopped = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      void listMyNotificationsAction({})
        .then((result) => {
          if (!stopped && result.ok) setInbox(result.data);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(load, BELL_REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  const open = (id: string) => {
    setInbox((current) => ({
      items: current.items.filter((n) => n.id !== id),
      unread: Math.max(0, current.unread - (current.items.some((n) => n.id === id) ? 1 : 0)),
    }));
    void markNotificationsReadAction({ ids: [id] }).catch(() => undefined);
  };
  return { ...inbox, open };
}

export function useBellItems(items: readonly NotificationItem[]): BellItem[] {
  const t = useTranslations("notifications.templates");
  const locale = useLocale() as UiLocale;
  return useMemo(
    () =>
      items.map((n) => {
        const text = describeNotice(n.template, n.data, t as unknown as NoticeTranslate, locale);
        return {
          id: n.id,
          time: <DateText value={n.createdAt} format="relative" />,
          unread: !n.read,
          ...text,
        };
      }),
    [items, t, locale],
  );
}
