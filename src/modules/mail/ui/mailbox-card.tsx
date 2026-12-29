"use client";

import { Pause, Play, PlugZap, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  StatusBadge,
  useRefreshWhile,
} from "@/ui";

import { mailboxErrorKey, type MailboxItem } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

type Action = MailAction;

/**
 * One connected mailbox: address, status, last sync, the error to fix, and
 * Pause, Resume, Reconnect and Disconnect. Used on Mail Accounts and on
 * Shared Inboxes.
 */
export function MailboxCard({
  mailbox,
  title,
  pause,
  disconnect,
  reconnect,
  children,
}: {
  mailbox: MailboxItem;
  title: string;
  pause: Action;
  disconnect: Action;
  /** Connects again (error or still connecting); true when the browser leaves for Google. */
  reconnect?: () => Promise<boolean>;
  children?: React.ReactNode;
}) {
  const t = useTranslations("mail.accounts");
  const { busy, run } = useMailAction();
  const [connecting, setConnecting] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const error = mailbox.errorCode ? t(mailboxErrorKey(mailbox.provider, mailbox.errorCode)) : null;
  useRefreshWhile(mailbox.status === "connecting");

  return (
    <Card
      title={title}
      actions={
        <div className="flex flex-wrap gap-2">
          {mailbox.status === "active" ? (
            <Button
              variant="secondary"
              iconLeft={<Pause />}
              disabled={busy}
              onClick={() =>
                void run(pause, { mailboxId: mailbox.id, paused: true, version: mailbox.version })
              }
            >
              {t("pause")}
            </Button>
          ) : null}
          {mailbox.status === "paused" ? (
            <Button
              variant="secondary"
              iconLeft={<Play />}
              disabled={busy}
              onClick={() =>
                void run(pause, { mailboxId: mailbox.id, paused: false, version: mailbox.version })
              }
            >
              {t("resume")}
            </Button>
          ) : null}
          {reconnect && (mailbox.status === "error" || mailbox.status === "connecting") ? (
            <Button
              variant="primary"
              iconLeft={<PlugZap />}
              disabled={busy || connecting}
              onClick={() => {
                // reconnect() leaves for Google on success, so stay disabled;
                // it reports its own failures.
                setConnecting(true);
                void reconnect().then(
                  (left) => {
                    if (!left) setConnecting(false);
                  },
                  () => setConnecting(false),
                );
              }}
            >
              {t("reconnect")}
            </Button>
          ) : null}
          <Button
            variant="danger"
            iconLeft={<Unplug />}
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            {t("disconnect")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Alert tone="danger" title={error} /> : null}
        {mailbox.status === "connecting" ? <Alert tone="info" title={t("connectingHint")} /> : null}
        <DescriptionList
          columns={2}
          items={[
            { label: t("address"), value: mailbox.address },
            { label: t("provider"), value: t(`providers.${mailbox.provider}`) },
            {
              label: t("status"),
              value: <StatusBadge domain="mailbox" status={mailbox.status} />,
            },
            ...(mailbox.displayName ? [{ label: t("name"), value: mailbox.displayName }] : []),
            {
              label: t("lastSync"),
              value: mailbox.lastSyncAt ? (
                <DateText value={mailbox.lastSyncAt} format="datetime" />
              ) : (
                t("never")
              ),
            },
          ]}
        />
        {children}
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("disconnectTitle")}
        description={t(mailbox.provider === "zoho" ? "disconnectBodyZoho" : "disconnectBody")}
        confirmLabel={t("disconnect")}
        tone="danger"
        onConfirm={async () => {
          if (!(await run(disconnect, { mailboxId: mailbox.id }))) throw new Error("refused");
        }}
      />
    </Card>
  );
}
