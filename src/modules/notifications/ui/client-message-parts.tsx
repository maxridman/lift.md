"use client";

import { Clock, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
  useToast,
} from "@/ui";

import type { ClientMessageRow } from "../db/client-messages";
import { CLIENT_TEMPLATE_CHANNELS, clientSendFormSchema } from "../schemas";

/*
 * Client messages on the pages that send them (CRM revision 2 PR H2,
 * ADR-086): the send drawer (template + channel), the "Send the client a
 * notice now?" prompt with Now / Not now, and the log of messages sent.
 */

/** A template a sender may pick: active, of the right purpose. */
export interface SendTemplate {
  id: string;
  name: string;
  channel: (typeof CLIENT_TEMPLATE_CHANNELS)[number];
  /** The texts as written, `{fields}` unfilled: the drawer previews them. */
  bodyRo: string;
  bodyRu: string;
}

type Action<T = unknown> = (values: unknown) => Promise<ActionResult<T>>;

export function ClientSendDrawer<T>({
  open,
  onOpenChange,
  formId,
  title,
  description,
  templates,
  hidden,
  action,
  success,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formId: string;
  title: string;
  description?: string;
  templates: readonly SendTemplate[];
  /** The ids the action needs besides the template and channel. */
  hidden: Record<string, unknown>;
  action: Action<T>;
  success: string;
  onDone?: (value: T) => void;
}) {
  const t = useTranslations("notifications.clientSend");
  const tc = useTranslations("notifications.clientTemplates.channels");
  const first = templates[0];
  if (!open) return null;
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId={formId}
      title={title}
      description={description}
      submitLabel={t("send")}
      schema={clientSendFormSchema}
      defaults={{ ...hidden, templateId: first?.id ?? "", channel: first?.channel ?? "sms" }}
      fields={[
        {
          name: "templateId",
          label: t("template"),
          kind: "select",
          required: true,
          options: templates.map((tp) => ({ value: tp.id, label: tp.name })),
        },
        {
          name: "channel",
          label: t("channel"),
          kind: "select",
          required: true,
          hint: t("channelHint"),
          options: CLIENT_TEMPLATE_CHANNELS.map((c) => ({ value: c, label: tc(c) })),
        },
      ]}
      summary={(values) => {
        const picked = templates.find((tp) => tp.id === values.templateId);
        return picked ? (
          <div className="flex flex-col gap-1 rounded-md border border-border bg-surface-muted p-3 text-body">
            <p className="text-label text-text-muted">{t("preview")}</p>
            <p className="whitespace-pre-wrap">{picked.bodyRo}</p>
            <p className="text-label text-text-muted">{t("previewRu")}</p>
            <p className="whitespace-pre-wrap">{picked.bodyRu}</p>
          </div>
        ) : null;
      }}
      action={action}
      success={success}
      onDone={onDone}
    />
  );
}

/** A button that opens the send drawer (debtor reminders). */
export function ClientSendButton<T>({
  label,
  title,
  description,
  templates,
  hidden,
  action,
  success,
  disabled,
}: {
  label: string;
  title: string;
  description?: string;
  templates: readonly SendTemplate[];
  hidden: Record<string, unknown>;
  action: Action<T>;
  success: string;
  disabled?: boolean;
}) {
  const t = useTranslations("notifications.clientSend");
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const noTemplate = templates.length === 0;
  return (
    <>
      <Button
        variant="secondary"
        iconLeft={<Send />}
        disabled={disabled || noTemplate}
        title={noTemplate ? t("noTemplate") : undefined}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <ClientSendDrawer
        open={open}
        onOpenChange={setOpen}
        formId="send-client-message"
        title={title}
        description={description}
        templates={templates}
        hidden={hidden}
        action={action}
        success={success}
        onDone={(value) => {
          // A bulk send says how many clients it skipped (nothing owed, no contact, ...).
          const skipped = (value as { skipped?: unknown[] } | null)?.skipped?.length ?? 0;
          if (skipped > 0) toast.add({ tone: "warning", title: t("skipped", { n: skipped }) });
        }}
      />
    </>
  );
}

/**
 * "Send the client a notice now?": Now opens the send drawer, Not now puts
 * it off with a task for tomorrow. Once answered, it says what was done and
 * still lets the person send.
 */
export function NoticePrompt({
  title,
  description,
  state,
  at,
  templates,
  hidden,
  send,
  postpone,
}: {
  title: string;
  description: string;
  state: "ask" | "sent" | "postponed";
  at: Date | null;
  templates: readonly SendTemplate[];
  hidden: Record<string, unknown>;
  send: Action;
  postpone: Action;
}) {
  const t = useTranslations("notifications.clientSend");
  const run = useActionRunner();
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const noTemplate = templates.length === 0;
  const notNow = async () => {
    setBusy(true);
    try {
      await run(() => postpone(hidden), t("postponed"));
    } catch {
      // The problem was already shown.
    } finally {
      setBusy(false);
    }
  };
  const answered =
    state === "ask" || !at ? null : (
      <>
        {t(state === "sent" ? "sentOn" : "postponedOn")} <DateText value={at} format="datetime" />
      </>
    );
  return (
    <>
      <Alert
        tone={state === "ask" ? "warning" : "info"}
        title={title}
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={state === "ask" ? "primary" : "secondary"}
              iconLeft={<Send />}
              disabled={noTemplate}
              onClick={() => setSending(true)}
            >
              {t("now")}
            </Button>
            {state === "ask" ? (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Clock />}
                loading={busy}
                onClick={notNow}
              >
                {t("notNow")}
              </Button>
            ) : null}
          </div>
        }
      >
        {answered ?? description}
        {noTemplate ? <span className="block">{t("noTemplate")}</span> : null}
      </Alert>
      <ClientSendDrawer
        open={sending}
        onOpenChange={setSending}
        formId="send-client-notice"
        title={title}
        description={description}
        templates={templates}
        hidden={hidden}
        action={send}
        success={t("sent")}
      />
    </>
  );
}

const logDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [100],
  defaultPageSize: 100,
});

/** The messages sent to one client, and the notices put off, newest first. */
export function ClientMessagesCard({ messages }: { messages: ClientMessageRow[] }) {
  const t = useTranslations("notifications.clientLog");
  const tp = useTranslations("notifications.clientTemplates.purposes");
  const tc = useTranslations("notifications.clientTemplates.channels");
  const [state, setState] = useTableUrlState(logDef, "m");
  const columns: SortableColumn<ClientMessageRow>[] = [
    {
      id: "at",
      header: t("at"),
      card: "title",
      nowrap: true,
      sortValue: (m) => m.createdAt,
      cell: (m) => <DateText value={m.createdAt} format="datetime" />,
    },
    {
      id: "purpose",
      header: t("purpose"),
      card: "subtitle",
      sortValue: (m) => tp(m.purpose),
      cell: (m) => tp(m.purpose),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (m) =>
        m.status === "sent" ? t("sent", { n: m.recipients.length }) : t("postponed"),
      cell: (m) =>
        m.status === "sent" ? (
          <Badge tone="success">{t("sent", { n: m.recipients.length })}</Badge>
        ) : (
          <Badge tone="neutral">{t("postponed")}</Badge>
        ),
    },
    {
      id: "channel",
      header: t("channel"),
      sortValue: (m) => (m.channel ? tc(m.channel) : null),
      cell: (m) => (m.channel ? tc(m.channel) : "—"),
    },
    {
      id: "text",
      header: t("text"),
      sortValue: (m) => m.body,
      cell: (m) => <span className="line-clamp-2 text-text-muted">{m.body ?? "—"}</span>,
    },
  ];
  return (
    <Card title={t("title")} description={t("hint")} padding="none">
      <DataTable
        tableId="client-messages"
        label={t("title")}
        columns={columns}
        rows={messages}
        getRowId={(m) => m.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
    </Card>
  );
}
