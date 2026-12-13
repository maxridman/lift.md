"use client";

import { Mail, Paperclip, Search, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  Badge,
  buttonVariants,
  Card,
  cn,
  DateText,
  EmptyState,
  Input,
  PageHeader,
  Tabs,
} from "@/ui";

import { FOLDER_TABS, type FolderTab, type InboxMailboxItem, type ThreadItem } from "./types";

/**
 * Mail (M9 phase 4, ADR-065): the user's own mailbox and the shared inboxes
 * they belong to, one at a time, by folder, newest first. Selection, folder,
 * search and paging live in the URL.
 */
export function MailInboxScreen({
  mailboxes,
  mailboxId,
  folder,
  q,
  threads,
  nextCursor,
}: {
  mailboxes: InboxMailboxItem[];
  mailboxId: string | null;
  folder: FolderTab;
  q: string;
  threads: ThreadItem[];
  nextCursor: string | null;
}) {
  const t = useTranslations("mail.inbox");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(q);

  const href = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const values = { mailbox: mailboxId, folder, q: q || null, ...over };
    for (const [k, v] of Object.entries(values)) if (v) p.set(k, v);
    return `${pathname}?${p.toString()}`;
  };

  const accounts = (
    <Link href="/mail/accounts" className={buttonVariants({ variant: "secondary" })}>
      <Settings aria-hidden className="size-4" />
      {t("accounts")}
    </Link>
  );

  if (mailboxes.length === 0) {
    return (
      <>
        <PageHeader title={tn("mail")} description={t("description")} actions={accounts} />
        <Card>
          <EmptyState
            icon={Mail}
            title={t("noMailboxes")}
            description={t("noMailboxesHint")}
            action={
              <Link href="/mail/accounts" className={buttonVariants({ variant: "primary" })}>
                {t("connect")}
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title={tn("mail")} description={t("description")} actions={accounts} />
      <div className="flex flex-col gap-section lg:flex-row">
        <nav aria-label={t("mailboxes")} className="lg:w-64 lg:shrink-0">
          <ul className="flex flex-row flex-wrap gap-2 lg:flex-col">
            {mailboxes.map((m) => (
              <li key={m.id}>
                <Link
                  href={href({ mailbox: m.id, folder: "inbox", q: null, cursor: null })}
                  aria-current={m.id === mailboxId ? "page" : undefined}
                  className={cn(
                    "text-sm flex items-center justify-between gap-2 rounded-md px-3 py-2",
                    m.id === mailboxId
                      ? "bg-primary-subtle font-medium text-primary"
                      : "hover:bg-surface-muted",
                  )}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">
                      {m.kind === "personal" ? t("myMailbox") : (m.displayName ?? m.address)}
                    </span>
                    <span className="text-xs truncate text-text-muted">{m.address}</span>
                  </span>
                  {m.unread > 0 ? (
                    <Badge tone="primary">
                      <span aria-hidden>{m.unread}</span>
                      <span className="sr-only">{t("unreadCount", { count: m.unread })}</span>
                    </Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Tabs
            panels={false}
            value={folder}
            onValueChange={(v) => router.push(href({ folder: v, cursor: null }))}
            items={FOLDER_TABS.map((v) => ({ value: v, label: t(`folders.${v}`), content: null }))}
          />
          <form
            key={`${mailboxId}:${q}`}
            role="search"
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(href({ q: search.trim() || null, cursor: null }));
            }}
          >
            <Input
              aria-label={t("search")}
              placeholder={t("searchHint")}
              value={search}
              maxLength={200}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="submit" className={buttonVariants({ variant: "secondary" })}>
              <Search aria-hidden className="size-4" />
              {t("search")}
            </button>
          </form>

          <Card>
            {threads.length === 0 ? (
              <EmptyState title={q ? t("noResults") : t(`empty.${folder}`)} />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {threads.map((th) => (
                  <li key={th.id}>
                    <Link
                      href={`/mail/threads/${th.id}`}
                      className="flex flex-col gap-1 px-2 py-3 hover:bg-surface-muted sm:flex-row sm:items-start sm:gap-4"
                    >
                      <span
                        className={cn(
                          "text-sm w-48 shrink-0 truncate",
                          th.unread > 0 && "font-semibold",
                        )}
                      >
                        {th.fromName ?? th.fromAddress ?? t("unknownSender")}
                        {th.messages > 1 ? (
                          <span className="ml-1 text-text-muted">({th.messages})</span>
                        ) : null}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className={cn("text-sm truncate", th.unread > 0 && "font-semibold")}>
                          {th.unread > 0 ? <span className="sr-only">{t("unread")} </span> : null}
                          {th.subject || t("noSubject")}
                        </span>
                        <span className="text-xs truncate text-text-muted">{th.snippet}</span>
                        {th.clients.length > 0 ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {th.clients.map((c) => (
                              <Badge key={c.id} tone={th.domainOnly ? "warning" : "info"}>
                                {th.domainOnly ? t("domainMatch", { name: c.name }) : c.name}
                              </Badge>
                            ))}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs flex shrink-0 items-center gap-2 text-text-muted">
                        {th.hasAttachments ? (
                          <Paperclip
                            role="img"
                            aria-label={t("hasAttachments")}
                            className="size-4"
                          />
                        ) : null}
                        <DateText value={th.lastMessageAt} format="datetime" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {nextCursor ? (
            <div className="flex justify-end">
              <Link
                href={href({ cursor: nextCursor })}
                className={buttonVariants({ variant: "secondary" })}
              >
                {t("older")}
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
