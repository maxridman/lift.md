"use client";

import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Forward,
  Image as ImageIcon,
  Inbox,
  MailOpen,
  Reply,
  ReplyAll,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import {
  Avatar,
  Badge,
  Button,
  buttonVariants,
  Card,
  DateText,
  hasRemoteImages,
  IconButton,
  SafeHtmlFrame,
} from "@/ui";

import { AttachmentList } from "./attachment-list";
import { ComposeForm, type SendAction } from "./compose-form";
import { OutgoingList } from "./outgoing-list";
import { type QueueActions, QueueBar } from "./queue-bar";
import { type ComposeKind, draftFor, replyKinds } from "./reply-draft";
import { type ClientActions, ThreadClients } from "./thread-clients";
import type {
  AttachmentActions,
  ComposeDraft,
  ComposeSender,
  MessageItem,
  OutgoingEntry,
  SaveTarget,
  ThreadDetail,
} from "./types";
import { picturesInText, useInlineImages } from "./use-attachments";
import { type MailAction, useMailAction } from "./use-mail-action";

type ThreadAction = "read" | "unread" | "archive" | "inbox" | "trash" | "untrash";

/**
 * One thread (M9 phase 4): the messages oldest first, inert HTML in a
 * sandboxed frame with "Show Images", attachments that open in place, and
 * for those who may change the mailbox: read, archive, trash, reply, reply
 * all and forward, written under the messages (earlier messages have their
 * own buttons for it). Opening marks it read. A shared inbox's conversation
 * shows its place in the queue instead of Archive (phase 5).
 */
export function MailThreadScreen({
  thread,
  change,
  attachments,
  saveTargets,
  sender,
  canAttach,
  send,
  outgoing,
  retry,
  discard,
  showClientLinks,
  queueActions,
  clientActions,
  create = null,
}: {
  thread: ThreadDetail;
  change: MailAction;
  attachments: AttachmentActions;
  /** Folders "Save to Files" offers; none hides it. */
  saveTargets: SaveTarget[];
  /** The address answers go out from; null for those who only read. */
  sender: ComposeSender | null;
  canAttach: boolean;
  send: SendAction;
  /** Answers on their way or not sent. */
  outgoing: OutgoingEntry[];
  retry: MailAction;
  discard: MailAction;
  /** Link client names to their page (with `register.read`). */
  showClientLinks: boolean;
  queueActions: QueueActions;
  /** Link and remove clients; null without `register.read`. */
  clientActions: ClientActions | null;
  /** The "Create" menu, made by the page from other modules' forms. */
  create?: ReactNode;
}) {
  const t = useTranslations("mail.thread");
  const tc = useTranslations("mail.compose");
  const router = useRouter();
  const { busy, run } = useMailAction();
  const opened = useRef<string | null>(null);
  const [writing, setWriting] = useState<{ kind: ComposeKind; draft: ComposeDraft } | null>(null);

  const live = thread.messages.filter((m) => !m.trashed);
  const trashed = live.length === 0;
  const inInbox = live.some((m) => m.inInbox);
  const unread = live.some((m) => m.unread);
  // A shared inbox closes and reopens instead (QueueBar).
  const queued = thread.queue !== null;
  const act = (action: ThreadAction) => run(change, { threadId: thread.id, action });

  useEffect(() => {
    // Like Gmail: opening a thread marks it read (once, and only for those who may change it).
    if (opened.current === thread.id || !thread.canWork || !unread) return;
    opened.current = thread.id;
    void run(change, { threadId: thread.id, action: "read" });
  }, [change, run, thread.canWork, thread.id, unread]);

  /** Focus goes back to the answer buttons when the form closes, not to the top of the page. */
  const closed = useRef(false);
  const answers = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (writing || !closed.current) return;
    closed.current = false;
    answers.current?.querySelector("button")?.focus();
  }, [writing]);
  const close = () => {
    closed.current = true;
    setWriting(null);
  };

  const last = live.at(-1);
  const mayWrite = sender !== null && thread.mailbox.active;
  const write = useCallback(
    (kind: ComposeKind, message: MessageItem) =>
      setWriting({ kind, draft: draftFor(kind, message, thread.subject, thread.mailbox.address) }),
    [thread.subject, thread.mailbox.address],
  );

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
            {!queued && !trashed && inInbox ? (
              <IconButton
                size="sm"
                label={t("archive")}
                disabled={busy}
                onClick={() => void act("archive")}
              >
                <Archive />
              </IconButton>
            ) : null}
            {!queued && !trashed && !inInbox ? (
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
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <span className="text-xs truncate text-text-muted">{thread.mailbox.label}</span>
          {thread.canWork ? create : null}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-1">
        <h1 className="text-section-title break-words text-text">
          {thread.subject || t("noSubject")}
        </h1>
        <ThreadClients
          threadId={thread.id}
          clients={thread.clients}
          showLinks={showClientLinks}
          actions={thread.canWork ? clientActions : null}
        />
      </div>

      {thread.queue && !trashed ? (
        <QueueBar
          threadId={thread.id}
          queue={thread.queue}
          canWork={thread.canWork}
          actions={queueActions}
        />
      ) : null}
      {thread.links.length > 0 ? (
        <ul aria-label={t("links")} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
          {thread.links.map((l) => (
            <li key={l.id} className="text-sm">
              <span className="text-text-muted">{t(`create.${l.type}`)}</span>
              {l.href ? (
                <>
                  {": "}
                  <Link href={l.href} className="text-primary hover:underline">
                    {l.label ?? t("openLink")}
                  </Link>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <Card padding="none">
        <ul className="flex flex-col divide-y divide-border">
          {thread.messages.map((m) => (
            <li key={m.id}>
              <MessageCard
                message={m}
                subject={thread.subject}
                attachments={attachments}
                saveTargets={saveTargets}
                kinds={
                  mayWrite && !writing && m !== last && !m.trashed
                    ? replyKinds(m, thread.mailbox.address)
                    : []
                }
                onWrite={(kind) => write(kind, m)}
              />
            </li>
          ))}
        </ul>
      </Card>

      <OutgoingList items={outgoing} canWork={thread.canWork} retry={retry} discard={discard} />

      {sender && writing ? (
        <Card title={tc(`title.${writing.kind}`)}>
          <ComposeForm
            key={`${writing.kind}:${writing.draft.sourceMessageId}`}
            sender={sender}
            draft={writing.draft}
            canAttach={canAttach}
            send={send}
            onSent={() => {
              close();
              router.refresh();
            }}
            onCancel={close}
          />
        </Card>
      ) : null}
      {mayWrite && !writing && last ? (
        <div ref={answers} className="flex flex-wrap gap-2">
          {replyKinds(last, thread.mailbox.address).map((kind) => {
            const Icon = KIND_ICONS[kind];
            return (
              <Button
                key={kind}
                variant="secondary"
                iconLeft={<Icon />}
                onClick={() => write(kind, last)}
              >
                {tc(`title.${kind}`)}
              </Button>
            );
          })}
        </div>
      ) : null}
      {sender && !thread.mailbox.active ? (
        <p className="text-sm text-text-muted">{tc("inactive")}</p>
      ) : null}
    </div>
  );
}

const KIND_ICONS = { reply: Reply, reply_all: ReplyAll, forward: Forward } as const;

function MessageCard({
  message: m,
  subject,
  attachments,
  saveTargets,
  kinds,
  onWrite,
}: {
  message: MessageItem;
  subject: string;
  attachments: AttachmentActions;
  saveTargets: SaveTarget[];
  /** Answers offered on an earlier message; the last one has the buttons under the thread. */
  kinds: ComposeKind[];
  onWrite: (kind: ComposeKind) => void;
}) {
  const t = useTranslations("mail.thread");
  const tc = useTranslations("mail.compose");
  const [images, setImages] = useState(false);
  const from = m.participants.find((p) => p.role === "from");
  const list = (role: string) =>
    m.participants
      .filter((p) => p.role === role)
      .map((p) => (p.name ? `${p.name} <${p.address}>` : p.address))
      .join(", ");
  const html = useInlineImages(m.bodyHtml, m.attachments, attachments);
  const pictures = picturesInText(m.bodyHtml, m.attachments);
  const files = m.attachments.filter((a) => !pictures.includes(a));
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
            {kinds.map((kind) => {
              const Icon = KIND_ICONS[kind];
              return (
                <IconButton
                  key={kind}
                  size="sm"
                  label={tc(`title.${kind}`)}
                  onClick={() => onWrite(kind)}
                >
                  <Icon />
                </IconButton>
              );
            })}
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
      {html ? (
        <SafeHtmlFrame html={html} title={subject || t("noSubject")} showImages={images} />
      ) : (
        <p className="text-sm break-words whitespace-pre-wrap">{m.bodyText}</p>
      )}
      {files.length > 0 ? (
        <AttachmentList files={files} actions={attachments} saveTargets={saveTargets} />
      ) : null}
    </article>
  );
}
