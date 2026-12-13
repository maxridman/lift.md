"use client";

import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Image as ImageIcon,
  Inbox,
  MailOpen,
  Paperclip,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Avatar,
  Badge,
  Button,
  buttonVariants,
  Card,
  DateText,
  formatBytes,
  hasRemoteImages,
  IconButton,
  SafeHtmlFrame,
} from "@/ui";

import type { MessageItem, ThreadDetail } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

type ThreadAction = "read" | "unread" | "archive" | "inbox" | "trash" | "untrash";

/**
 * One thread (M9 phase 4): the messages oldest first, inert HTML in a
 * sandboxed frame with "Show Images", attachments listed, and read, archive
 * and trash for those who may change the mailbox. Opening marks it read.
 */
export function MailThreadScreen({
  thread,
  change,
  showClientLinks,
}: {
  thread: ThreadDetail;
  change: MailAction;
  /** Link client names to their page (with `register.read`). */
  showClientLinks: boolean;
}) {
  const t = useTranslations("mail.thread");
  const { busy, run } = useMailAction();
  const opened = useRef<string | null>(null);

  const live = thread.messages.filter((m) => !m.trashed);
  const trashed = live.length === 0;
  const inInbox = live.some((m) => m.inInbox);
  const unread = live.some((m) => m.unread);
  const act = (action: ThreadAction) => run(change, { threadId: thread.id, action });

  useEffect(() => {
    // Like Gmail: opening a thread marks it read (once, and only for those who may change it).
    if (opened.current === thread.id || !thread.canWork || !unread) return;
    opened.current = thread.id;
    void run(change, { threadId: thread.id, action: "read" });
  }, [change, run, thread.canWork, thread.id, unread]);

  const back = `/mail?mailbox=${thread.mailbox.id}`;

  return (
    <div className="flex flex-col gap-3">
      <div
        role="toolbar"
        aria-label={t("actions")}
        className="flex h-10 items-center gap-1 border-b border-border"
      >
        <Link
          href={back}
          aria-label={t("back")}
          title={t("back")}
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
          <ArrowLeft aria-hidden className="size-4" />
        </Link>
        {thread.canWork ? (
          <>
            {!trashed && inInbox ? (
              <IconButton
                size="sm"
                label={t("archive")}
                disabled={busy}
                onClick={() => void act("archive")}
              >
                <Archive />
              </IconButton>
            ) : null}
            {!trashed && !inInbox ? (
              <IconButton
                size="sm"
                label={t("moveToInbox")}
                disabled={busy}
                onClick={() => void act("inbox")}
              >
                <Inbox />
              </IconButton>
            ) : null}
            {trashed ? (
              <IconButton
                size="sm"
                label={t("restore")}
                disabled={busy}
                onClick={() => void act("untrash")}
              >
                <ArchiveRestore />
              </IconButton>
            ) : (
              <IconButton
                size="sm"
                label={t("trash")}
                disabled={busy}
                onClick={() => void act("trash")}
              >
                <Trash2 />
              </IconButton>
            )}
            {!trashed && !unread ? (
              <IconButton
                size="sm"
                label={t("markUnread")}
                disabled={busy}
                onClick={() => void act("unread")}
              >
                <MailOpen />
              </IconButton>
            ) : null}
          </>
        ) : null}
        <span className="text-xs ml-auto truncate text-text-muted">{thread.mailbox.label}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-1">
        <h1 className="text-section-title break-words text-text">
          {thread.subject || t("noSubject")}
        </h1>
        {thread.clients.length > 0 ? (
          <span
            role="group"
            className="flex flex-wrap items-center gap-1"
            aria-label={t("clients")}
          >
            {thread.clients.map((c) => {
              const label = c.match === "domain" ? t("domainMatch", { name: c.name }) : c.name;
              const badge = <Badge tone={c.match === "domain" ? "warning" : "info"}>{label}</Badge>;
              return showClientLinks ? (
                <Link key={c.id} href={`/register/clients/${c.id}`}>
                  {badge}
                </Link>
              ) : (
                <span key={c.id}>{badge}</span>
              );
            })}
          </span>
        ) : null}
      </div>

      <Card padding="none">
        <ul className="flex flex-col divide-y divide-border">
          {thread.messages.map((m) => (
            <li key={m.id}>
              <MessageCard message={m} subject={thread.subject} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function MessageCard({ message: m, subject }: { message: MessageItem; subject: string }) {
  const t = useTranslations("mail.thread");
  const [images, setImages] = useState(false);
  const from = m.participants.find((p) => p.role === "from");
  const list = (role: string) =>
    m.participants
      .filter((p) => p.role === role)
      .map((p) => (p.name ? `${p.name} <${p.address}>` : p.address))
      .join(", ");
  const files = m.attachments.filter((a) => !a.inline);
  const remote = m.bodyHtml !== null && hasRemoteImages(m.bodyHtml);

  return (
    <article
      className="flex flex-col gap-3 p-4"
      aria-label={from ? (from.name ?? from.address) : undefined}
    >
      <div className="flex items-start gap-3">
        <Avatar name={from ? (from.name ?? from.address) : "?"} size="sm" />
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
          <div className="text-sm flex min-w-0 flex-col">
            <span className="font-medium">
              {from ? (from.name ?? from.address) : t("unknownSender")}
              {from?.name ? (
                <span className="ml-1 font-normal text-text-muted">&lt;{from.address}&gt;</span>
              ) : null}
            </span>
            {list("to") ? (
              <span className="text-text-muted">{t("to", { list: list("to") })}</span>
            ) : null}
            {list("cc") ? (
              <span className="text-text-muted">{t("cc", { list: list("cc") })}</span>
            ) : null}
          </div>
          <span className="text-xs flex items-center gap-2 text-text-muted">
            {m.direction === "out" ? <Badge>{t("sent")}</Badge> : null}
            {m.trashed ? <Badge tone="danger">{t("inTrash")}</Badge> : null}
            <DateText value={m.sentAt} format="list" />
          </span>
        </div>
      </div>
      {remote && !images ? (
        <div className="text-sm flex flex-wrap items-center gap-2 rounded-md bg-surface-muted px-3 py-2">
          <span>{t("imagesBlocked")}</span>
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<ImageIcon />}
            onClick={() => setImages(true)}
          >
            {t("showImages")}
          </Button>
        </div>
      ) : null}
      {m.bodyHtml ? (
        <SafeHtmlFrame html={m.bodyHtml} title={subject || t("noSubject")} showImages={images} />
      ) : (
        <p className="text-sm break-words whitespace-pre-wrap">{m.bodyText}</p>
      )}
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("attachments")}>
          {files.map((a) => (
            <li
              key={a.id}
              className="text-sm flex items-center gap-2 rounded-md border border-border px-3 py-1.5"
            >
              <Paperclip aria-hidden className="size-4 text-text-muted" />
              <span className="max-w-60 truncate">{a.filename}</span>
              <span className="text-xs text-text-muted">{formatBytes(a.sizeBytes)}</span>
              {a.state === "blocked" ? <Badge tone="danger">{t("blocked")}</Badge> : null}
              {a.state === "too_large" ? <Badge tone="warning">{t("tooLarge")}</Badge> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
