"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, Card, cn, DateText, EmptyState } from "@/ui";

import type { ThreadItem } from "./types";

/**
 * The client page's "Email" card (M9 phase 4): the latest threads linked to
 * the client, only from mailboxes the viewer already reads (their own and
 * their shared inboxes). A thread matched only by domain is highlighted.
 */
export function ClientEmailCard({ threads }: { threads: ThreadItem[] }) {
  const t = useTranslations("mail.clientCard");
  return (
    <Card title={t("title")}>
      {threads.length === 0 ? (
        <EmptyState title={t("empty")} description={t("emptyHint")} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {threads.map((th) => (
            <li key={th.id}>
              <Link
                href={`/mail/threads/${th.id}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2 hover:bg-surface-muted"
              >
                <span className="flex min-w-0 flex-col">
                  <span className={cn("text-sm truncate", th.unread > 0 && "font-semibold")}>
                    {th.subject || t("noSubject")}
                  </span>
                  <span className="text-xs truncate text-text-muted">
                    {th.fromName ?? th.fromAddress ?? ""}
                  </span>
                </span>
                <span className="text-xs flex items-center gap-2 text-text-muted">
                  {th.domainOnly ? <Badge tone="warning">{t("domainMatch")}</Badge> : null}
                  <DateText value={th.lastMessageAt} format="datetime" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
