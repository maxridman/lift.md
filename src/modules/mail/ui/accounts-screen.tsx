"use client";

import { Mail, PlugZap } from "lucide-react";
import { useTranslations } from "next-intl";

import { Alert, Button, Card, EmptyState, PageHeader } from "@/ui";

import { MailboxCard } from "./mailbox-card";
import type { MailboxItem, MailMode } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

type Action<T = unknown> = MailAction<T>;

const RESULTS = ["connecting", "consent_denied"] as const;
const isResult = (r: string): r is (typeof RESULTS)[number] =>
  (RESULTS as readonly string[]).includes(r);

/**
 * Mail Accounts (M9, ADR-065): the user's own corporate mailbox (connect with
 * Google, pause, disconnect) and the shared inboxes they belong to. Only the
 * owner ever sees their personal mailbox.
 */
export function MailAccountsScreen({
  mode,
  mailboxes,
  canConnect,
  result,
  connect,
  pause,
  disconnect,
}: {
  mode: MailMode;
  mailboxes: MailboxItem[];
  canConnect: boolean;
  /** The outcome Google's redirect brought back (`?result=`). */
  result: string | null;
  connect: Action<{ url: string }>;
  pause: Action;
  disconnect: Action;
}) {
  const t = useTranslations("mail.accounts");
  const tp = useTranslations("problems");
  const tn = useTranslations("nav");
  const { busy, connectAndGo } = useMailAction();
  const personal = mailboxes.find((m) => m.kind === "personal");
  const shared = mailboxes.filter((m) => m.kind === "shared");

  // Google's consent screen; it sends the browser back to the callback.
  const startConnect = () => connectAndGo(connect, { kind: "personal" });

  const outcome =
    result === null
      ? null
      : isResult(result)
        ? {
            tone: result === "connecting" ? ("success" as const) : ("warning" as const),
            text: t(`results.${result}`),
          }
        : { tone: "danger" as const, text: tp.has(result) ? tp(result) : tp("internal") };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("mail") }, { label: t("title") }]}
      />
      <div className="flex flex-col gap-section">
        {mode === "off" ? <Alert tone="info" title={t("off")} /> : null}
        {mode === "fake" ? <Alert tone="warning" title={t("fakeMode")} /> : null}
        {outcome ? <Alert tone={outcome.tone} title={outcome.text} /> : null}

        {personal ? (
          <MailboxCard
            mailbox={personal}
            title={t("myMailbox")}
            pause={pause}
            disconnect={disconnect}
            reconnect={canConnect && mode !== "off" ? startConnect : undefined}
          />
        ) : (
          <Card title={t("myMailbox")}>
            <EmptyState
              icon={Mail}
              title={t("empty")}
              description={t("emptyHint")}
              action={
                canConnect ? (
                  <Button
                    iconLeft={<PlugZap />}
                    disabled={busy || mode === "off"}
                    onClick={() => void startConnect()}
                  >
                    {t("connect")}
                  </Button>
                ) : undefined
              }
            />
          </Card>
        )}

        <Card title={t("sharedTitle")}>
          {shared.length === 0 ? (
            <EmptyState title={t("sharedEmpty")} description={t("sharedEmptyHint")} />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {shared.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="flex flex-col">
                    <span className="font-medium">{m.displayName ?? m.address}</span>
                    <span className="text-sm text-text-muted">{m.address}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
