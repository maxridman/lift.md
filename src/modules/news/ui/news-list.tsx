"use client";

import { Newspaper, Pin } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, type BadgeTone, Card, DateText, EmptyState, StatusBadge } from "@/ui";

import type { NewsItemView } from "./views";

const KIND_TONE: Record<NewsItemView["type"], BadgeTone> = {
  release: "info",
  event: "neutral",
  important: "warning",
};

/** A version's name for people: "Next version (in testing)" or "Version 2026.12.27". */
export function useVersionTitle() {
  const t = useTranslations("news");
  return (name: string) => (name === "next" ? t("nextVersion") : t("versionTitle", { name }));
}

/** The news items as a list of rows: kind, title, first lines, date, unread mark. */
export function NewsList({ items, compact = false }: { items: NewsItemView[]; compact?: boolean }) {
  const t = useTranslations("news");
  const version = useVersionTitle();
  if (items.length === 0) {
    return <EmptyState title={t("none")} description={t("noneHint")} />;
  }
  return (
    <ul
      data-guide="news.list"
      className="flex flex-col divide-y divide-border"
      data-testid="news-list"
    >
      {items.map((n) => (
        <li key={n.key} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-2">
            {n.unread ? (
              <span
                className="size-2 rounded-full bg-primary"
                aria-label={t("unread")}
                role="img"
              />
            ) : null}
            <Badge tone={KIND_TONE[n.type]}>{t(`kinds.${n.type}`)}</Badge>
            {n.pinned ? (
              <Badge tone="warning">
                <Pin aria-hidden className="size-3" /> {t("pinned")}
              </Badge>
            ) : null}
            {n.status && n.status !== "published" ? (
              <StatusBadge domain="newsPost" status={n.status} />
            ) : null}
            <span className="text-secondary text-text-muted">
              <DateText value={n.at} format="date" />
            </span>
          </div>
          <Link
            href={n.href}
            className={`font-medium text-primary hover:underline ${n.unread ? "font-semibold" : ""}`}
          >
            {n.release ? version(n.release) : n.title}
          </Link>
          <p className={`text-body text-text-muted ${compact ? "line-clamp-2" : "line-clamp-3"}`}>
            {n.release ? t("changes", { n: n.changes }) + " · " + n.summary : n.summary}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** "What's new" on Overview, Home and the phone home: the latest items and a link to all news. */
export function NewsCard({ items, unread }: { items: NewsItemView[]; unread: number }) {
  const t = useTranslations("news");
  return (
    <Card
      title={t("cardTitle")}
      description={unread ? t("unreadCount", { n: unread }) : undefined}
      actions={
        <Link href="/news" className="text-label font-medium text-primary hover:underline">
          {t("allNews")}
        </Link>
      }
      data-testid="news-card"
    >
      <NewsList items={items} compact />
    </Card>
  );
}

/** The latest item in one line, with the way to the rest (the start page, ADR-117). */
export function NewsStrip({ items, unread }: { items: NewsItemView[]; unread: number }) {
  const t = useTranslations("news");
  const version = useVersionTitle();
  const latest = items[0];
  return (
    <section
      aria-label={t("cardTitle")}
      data-slot="card"
      data-testid="news-card"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface px-card py-3"
    >
      <h2 className="flex items-center gap-2 text-label font-medium">
        <Newspaper aria-hidden className="size-4 text-text-subtle" />
        {t("cardTitle")}
      </h2>
      {latest ? (
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-2">
          <Badge tone={KIND_TONE[latest.type]}>{t(`kinds.${latest.type}`)}</Badge>
          <Link href={latest.href} className="min-w-0 truncate text-body hover:text-primary">
            {latest.release ? `${version(latest.release)} · ${latest.summary}` : latest.title}
          </Link>
        </div>
      ) : (
        <p className="flex-1 text-body text-text-muted">{t("none")}</p>
      )}
      <div className="flex items-center gap-3 text-label">
        {unread ? <span className="text-text-muted">{t("unreadCount", { n: unread })}</span> : null}
        <Link href="/news" className="font-medium text-primary hover:underline">
          {t("allNews")}
        </Link>
      </div>
    </section>
  );
}
