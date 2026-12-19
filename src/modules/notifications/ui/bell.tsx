"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import type { UiLocale } from "@/platform/dates";
import { DateText, type NotificationItem as BellItem } from "@/ui";

import { describeNotice, type NoticeTranslate } from "../service/describe";
import type { NotificationItem } from "../service/inbox";

/*
 * The bell's data for the app frame (docs/FRONTEND-ARCHITECTURE.md): turns
 * stored notifications into translated rows with a link.
 */
export { markNotificationsReadAction } from "../actions";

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
