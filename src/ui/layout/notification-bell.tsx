"use client";
/* Adapted from TailAdmin free v2.5.2 (MIT) notification-dropdown. Real data from M2. */
import { Bell } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "../lib/cn";
import { buttonVariants } from "../primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "../primitives/popover";

export interface NotificationItem {
  id: string;
  title: string;
  body?: string;
  /** Already formatted (DateText relative). */
  time: React.ReactNode;
  href?: string;
  unread?: boolean;
}

export function NotificationBell({
  items,
  unreadCount,
  onMarkAllRead,
  onOpen,
  allHref,
}: {
  items: readonly NotificationItem[];
  unreadCount: number;
  onMarkAllRead?: () => void;
  /** A row was opened (the app marks it read). */
  onOpen?: (id: string) => void;
  /** The page with every notification, linked at the bottom. */
  allHref?: string;
}) {
  const t = useTranslations("shell.notifications");
  const label = unreadCount > 0 ? t("labelUnread", { count: unreadCount }) : t("label");
  return (
    <Popover>
      <PopoverTrigger
        aria-label={label}
        title={label}
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "relative")}
      >
        <Bell />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute end-2 top-2 size-2 rounded-full bg-danger ring-2 ring-surface"
          />
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-overlay max-w-sm p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-card-title text-text">{t("title")}</p>
          {onMarkAllRead && unreadCount > 0 ? (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="text-label text-primary underline underline-offset-4"
            >
              {t("markAllRead")}
            </button>
          ) : null}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-body text-text-muted">{t("empty")}</p>
        ) : (
          <ul className="max-h-96 divide-y divide-border overflow-y-auto">
            {items.map((n) => {
              const inner = (
                <div className="flex gap-3 px-4 py-3 hover:bg-surface-hover">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.unread ? "bg-primary" : "bg-transparent",
                    )}
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-body text-text">{n.title}</p>
                    {n.body ? <p className="text-secondary text-text-muted">{n.body}</p> : null}
                    <p className="text-secondary text-text-subtle">{n.time}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.href ? (
                    <Link href={n.href} onClick={() => onOpen?.(n.id)}>
                      {inner}
                    </Link>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {allHref ? (
          <div className="border-t border-border px-4 py-3 text-center">
            <Link href={allHref} className="text-label text-primary underline underline-offset-4">
              {t("all")}
            </Link>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
