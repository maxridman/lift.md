"use client";

import { CheckCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { Button, Card, EmptyState, Pagination } from "@/ui";

import { markNotificationsReadAction } from "../actions";
import type { NotificationItem } from "../service/inbox";
import { useBellItems } from "./bell";

/**
 * All Notifications (Max 2026-12-19): every notice of the person, read or not,
 * newest first, 50 a page. The bell shows unread ones only and links here.
 * Opening a notice marks it read.
 */
export function AllNotificationsScreen({
  items,
  unread,
  nextCursor,
  isFirstPage,
}: {
  items: NotificationItem[];
  unread: number;
  nextCursor: string | null;
  isFirstPage: boolean;
}) {
  const t = useTranslations("notifications.all");
  const router = useRouter();
  const pathname = usePathname();
  const rows = useBellItems(items);
  const [busy, setBusy] = useState(false);

  const markAll = async () => {
    setBusy(true);
    await markNotificationsReadAction({}).catch(() => undefined);
    setBusy(false);
    router.refresh();
  };

  return (
    <Card
      title={t("listTitle")}
      actions={
        unread > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            iconLeft={<CheckCheck />}
            disabled={busy}
            onClick={() => void markAll()}
          >
            {t("markAllRead")}
          </Button>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="divide-y divide-border">
            {rows.map((n) => {
              const inner = (
                <div className="flex gap-3 py-3">
                  <span
                    aria-hidden="true"
                    className={
                      n.unread
                        ? "mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                        : "mt-1.5 size-2 shrink-0 rounded-full bg-transparent"
                    }
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p
                      className={
                        n.unread ? "text-body font-medium text-text" : "text-body text-text"
                      }
                    >
                      {n.unread ? <span className="sr-only">{t("unread")} </span> : null}
                      {n.title}
                    </p>
                    {n.body ? <p className="text-secondary text-text-muted">{n.body}</p> : null}
                    <p className="text-secondary text-text-subtle">{n.time}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.href ? (
                    <Link
                      href={n.href}
                      className="block hover:bg-surface-hover"
                      onClick={() => {
                        if (n.unread)
                          void markNotificationsReadAction({ ids: [n.id] }).catch(() => undefined);
                      }}
                    >
                      {inner}
                    </Link>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination
            nextCursor={nextCursor}
            isFirstPage={isFirstPage}
            onNext={(cursor) => router.push(`${pathname}?before=${encodeURIComponent(cursor)}`)}
            onFirst={() => router.push(pathname)}
          />
        </div>
      )}
    </Card>
  );
}
