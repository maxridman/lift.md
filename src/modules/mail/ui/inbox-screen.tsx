"use client";

import {
  Archive,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Inbox,
  type LucideIcon,
  Mail,
  Menu,
  Paperclip,
  PenLine,
  Search,
  Send,
  Settings,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  Badge,
  buttonVariants,
  Card,
  cn,
  DateText,
  Drawer,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  Select,
} from "@/ui";

import { OutgoingList } from "./outgoing-list";
import {
  FOLDER_TABS,
  type FolderTab,
  type InboxMailboxItem,
  type OutgoingEntry,
  type ThreadItem,
} from "./types";
import type { MailAction } from "./use-mail-action";

const FOLDER_ICONS: Record<FolderTab, LucideIcon> = {
  inbox: Inbox,
  sent: Send,
  archive: Archive,
  open: Inbox,
  assigned: UserCheck,
  done: CircleCheck,
  trash: Trash2,
};

/**
 * Mail (M9, ADR-065), laid out like Gmail because staff already know it:
 * folders and mailboxes in a narrow left rail, search on top, and one dense
 * row per conversation (sender, subject and snippet, date). Selection,
 * folder, search and paging live in the URL. A shared inbox has Open,
 * Assigned and Done in place of Inbox and Archive (phase 5).
 */
export function MailInboxScreen({
  mailboxes,
  mailboxId,
  folder,
  q,
  paged = false,
  threads,
  nextCursor,
  outgoing,
  retry,
  discard,
}: {
  mailboxes: InboxMailboxItem[];
  mailboxId: string | null;
  folder: FolderTab;
  q: string;
  /** True past the first page, to offer "Newer". */
  paged?: boolean;
  threads: ThreadItem[];
  nextCursor: string | null;
  /** Messages on their way or not sent. */
  outgoing: OutgoingEntry[];
  retry: MailAction;
  discard: MailAction;
}) {
  const t = useTranslations("mail.inbox");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(q);
  const [menuOpen, setMenuOpen] = useState(false);

  const href = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const values = { mailbox: mailboxId, folder, q: q || null, ...over };
    for (const [k, v] of Object.entries(values)) if (v) p.set(k, v);
    return `${pathname}?${p.toString()}`;
  };

  if (mailboxes.length === 0) {
    return (
      <>
        <PageHeader
          title={tn("mail")}
          description={t("description")}
          actions={
            <Link href="/mail/accounts" className={buttonVariants({ variant: "secondary" })}>
              <Settings aria-hidden className="size-4" />
              {t("accounts")}
            </Link>
          }
        />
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

  const current = mailboxes.find((m) => m.id === mailboxId) ?? mailboxes[0]!;
  const label = (m: InboxMailboxItem) =>
    m.kind === "personal" ? t("myMailbox") : (m.displayName ?? m.address);
  const railProps = { folder, current, mailboxes, href, label };

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">{tn("mail")}</h1>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
        <aside className="hidden lg:flex lg:w-56 lg:shrink-0">
          <MailRail {...railProps} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-2">
            <IconButton
              label={t("menu")}
              className="lg:hidden"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Menu />
            </IconButton>
            <Drawer
              open={menuOpen}
              onOpenChange={setMenuOpen}
              side="left"
              title={tn("mail")}
              className="lg:hidden"
            >
              <MailRail {...railProps} onNavigate={() => setMenuOpen(false)} />
            </Drawer>
            <form
              key={`${current.id}:${q}`}
              role="search"
              className="relative flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                router.push(href({ q: search.trim() || null, cursor: null }));
              }}
            >
              <button
                type="submit"
                aria-label={t("search")}
                title={t("search")}
                className="absolute top-1/2 left-3 z-10 -translate-y-1/2 text-text-muted hover:text-text"
              >
                <Search aria-hidden className="size-4" />
              </button>
              <Input
                aria-label={t("searchHint")}
                placeholder={`${t("search")}: ${t("searchHint")}`}
                value={search}
                maxLength={200}
                className="pl-10"
                onChange={(e) => setSearch(e.target.value)}
              />
            </form>
            <Link
              href="/mail/accounts"
              aria-label={t("accounts")}
              title={t("accounts")}
              className={buttonVariants({ variant: "ghost", size: "icon" })}
            >
              <Settings aria-hidden className="size-5" />
            </Link>
          </div>

          <OutgoingList
            items={outgoing}
            canWork={current.canWork}
            retry={retry}
            discard={discard}
          />

          <Card padding="none">
            <div className="flex h-10 items-center justify-between gap-2 border-b border-border px-4">
              <span className="text-sm min-w-0 truncate">
                <span className="font-semibold">{label(current)}</span>
                <span className="ml-2 text-text-muted">{current.address}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {paged ? (
                  <Link
                    href={href({ cursor: null })}
                    aria-label={t("newer")}
                    title={t("newer")}
                    className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                  >
                    <ChevronLeft aria-hidden className="size-4" />
                  </Link>
                ) : null}
                {nextCursor ? (
                  <Link
                    href={href({ cursor: nextCursor })}
                    aria-label={t("older")}
                    title={t("older")}
                    className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                  >
                    <ChevronRight aria-hidden className="size-4" />
                  </Link>
                ) : null}
              </span>
            </div>

            {threads.length === 0 ? (
              <EmptyState title={q ? t("noResults") : t(`empty.${folder}`)} />
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {threads.map((th) => (
                  <ThreadRow key={th.id} thread={th} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The number by a mailbox: unread mail, or what nobody has taken yet in a shared inbox. */
const waiting = (m: InboxMailboxItem) => (m.kind === "shared" ? m.open : m.unread);

/** Mailbox dropdown above the folders: the left rail, or the phone menu panel. */
function MailRail({
  folder,
  current,
  mailboxes,
  href,
  label,
  onNavigate,
}: {
  folder: FolderTab;
  current: InboxMailboxItem;
  mailboxes: InboxMailboxItem[];
  href: (over: Record<string, string | null>) => string;
  label: (m: InboxMailboxItem) => string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("mail.inbox");
  const router = useRouter();
  const railItem = (active: boolean) =>
    cn(
      "text-sm flex h-8 items-center gap-3 rounded-md px-3",
      active ? "bg-primary-subtle font-semibold text-primary" : "text-text hover:bg-surface-hover",
    );
  return (
    <div className="flex w-full flex-col gap-3">
      <Select
        aria-label={t("mailboxes")}
        className="w-full"
        value={current.id}
        options={mailboxes.map((m) => ({
          value: m.id,
          label: waiting(m) > 0 ? `${label(m)} (${waiting(m)})` : label(m),
        }))}
        onChange={(id) => {
          if (!id || id === current.id) return;
          onNavigate?.();
          router.push(href({ mailbox: id, folder: null, q: null, cursor: null }));
        }}
      />

      {current.canWork && current.status === "active" ? (
        <Link
          data-guide="mail.compose"
          href={`/mail/compose?mailbox=${current.id}`}
          className={cn(buttonVariants({ variant: "primary" }), "w-full")}
          onClick={onNavigate}
        >
          <PenLine aria-hidden className="size-4" />
          {t("compose")}
        </Link>
      ) : null}

      <nav aria-label={t("folderNav")}>
        <ul className="flex flex-col">
          {FOLDER_TABS[current.kind].map((f) => {
            const Icon = FOLDER_ICONS[f];
            const active = f === folder;
            return (
              <li key={f}>
                <Link
                  href={href({ folder: f, q: null, cursor: null })}
                  aria-current={active ? "page" : undefined}
                  className={railItem(active)}
                  onClick={onNavigate}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <span className="flex-1">{t(`folders.${f}`)}</span>
                  {f === FOLDER_TABS[current.kind][0] && waiting(current) > 0 ? (
                    <span className="text-xs font-semibold">
                      <span aria-hidden>{waiting(current)}</span>
                      <span className="sr-only">
                        {t(current.kind === "shared" ? "openCount" : "unreadCount", {
                          count: waiting(current),
                        })}
                      </span>
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** One conversation, one line on wide screens (Gmail's list row). */
function ThreadRow({ thread: th }: { thread: ThreadItem }) {
  const t = useTranslations("mail.inbox");
  const unread = th.unread > 0;
  return (
    <li>
      <Link
        href={`/mail/threads/${th.id}`}
        className={cn(
          "text-sm flex flex-col gap-0.5 px-4 py-2 hover:bg-surface-hover md:h-10 md:flex-row md:items-center md:gap-4 md:py-0",
          unread ? "bg-surface text-text" : "bg-surface-muted text-text-muted",
        )}
      >
        <span className="flex items-center justify-between gap-2 md:w-48 md:shrink-0">
          <span className={cn("truncate", unread && "font-semibold text-text")}>
            {th.fromName ?? th.fromAddress ?? t("unknownSender")}
            {th.messages > 1 ? (
              <span className="text-xs ml-1 font-normal text-text-muted">{th.messages}</span>
            ) : null}
          </span>
          <DateText
            value={th.lastMessageAt}
            format="list"
            className={cn("text-xs md:hidden", unread && "font-semibold text-text")}
          />
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {th.clients.slice(0, 2).map((c) => (
            <Badge key={c.id} tone={th.domainOnly ? "warning" : "info"} className="shrink-0">
              {th.domainOnly ? t("domainMatch", { name: c.name }) : c.name}
            </Badge>
          ))}
          {th.assignee ? <Badge className="shrink-0">{th.assignee}</Badge> : null}
          <span className="min-w-0 truncate">
            {unread ? <span className="sr-only">{t("unread")} </span> : null}
            <span className={cn(unread && "font-semibold text-text")}>
              {th.subject || t("noSubject")}
            </span>
            {th.snippet ? <span className="text-text-muted"> - {th.snippet}</span> : null}
          </span>
        </span>
        <span className="hidden shrink-0 items-center gap-3 md:flex">
          {th.hasAttachments ? (
            <Paperclip
              role="img"
              aria-label={t("hasAttachments")}
              className="size-4 text-text-muted"
            />
          ) : null}
          <DateText
            value={th.lastMessageAt}
            format="list"
            className={cn("text-xs w-14 text-right", unread && "font-semibold text-text")}
          />
        </span>
      </Link>
    </li>
  );
}
