"use client";

import { Mail, PlugZap } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Button, Card, EmptyState, PageHeader, SafeHtmlFrame } from "@/ui";

import { MailboxCard } from "./mailbox-card";
import type { MailboxItem, MailSetup } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";
import { ZohoConnectDrawer } from "./zoho-connect-drawer";

type Action<T = unknown> = MailAction<T>;

const RESULTS = ["connecting", "consent_denied"] as const;
const isResult = (r: string): r is (typeof RESULTS)[number] =>
  (RESULTS as readonly string[]).includes(r);

/**
 * Mail Accounts (M9, ADR-065): the user's own corporate mailbox (connect at
 * Gmail or Zoho, pause, disconnect) and the shared inboxes they belong to. Only the
 * owner ever sees their personal mailbox.
 */
export function MailAccountsScreen({
  setup,
  mailboxes,
  signatures,
  canConnect,
  result,
  connect,
  connectZoho,
  pause,
  disconnect,
}: {
  setup: MailSetup;
  mailboxes: MailboxItem[];
  /** The signature under each mailbox's messages, by mailbox id. */
  signatures: Readonly<Record<string, string | null>>;
  canConnect: boolean;
  /** The outcome Google's redirect brought back (`?result=`). */
  result: string | null;
  connect: Action<{ url: string }>;
  connectZoho: Action;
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
  const [zohoOpen, setZohoOpen] = useState(false);
  const startZoho = () => {
    setZohoOpen(true);
    return Promise.resolve(false);
  };
  const { mode, providers } = setup;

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
            reconnect={
              canConnect && providers.includes(personal.provider)
                ? personal.provider === "zoho"
                  ? startZoho
                  : startConnect
                : undefined
            }
          />
        ) : (
          <Card title={t("myMailbox")}>
            <EmptyState
              icon={Mail}
              title={t("empty")}
              description={t(
                providers.length === 1 && providers[0] === "zoho" ? "emptyHintZoho" : "emptyHint",
              )}
              action={
                canConnect ? (
                  <span className="flex flex-wrap justify-center gap-2">
                    {providers.length === 0 || providers.includes("gmail") ? (
                      <Button
                        data-guide="mail.connect"
                        iconLeft={<PlugZap />}
                        disabled={busy || mode === "off"}
                        onClick={() => void startConnect()}
                      >
                        {t("connect")}
                      </Button>
                    ) : null}
                    {providers.includes("zoho") ? (
                      <Button
                        data-guide="mail.connect-zoho"
                        iconLeft={<PlugZap />}
                        disabled={busy}
                        onClick={() => void startZoho()}
                      >
                        {t("connectZoho")}
                      </Button>
                    ) : null}
                  </span>
                ) : undefined
              }
            />
          </Card>
        )}

        {mailboxes.length > 0 ? (
          <Card title={t("signatures")}>
            <div className="flex flex-col gap-4">
              <p className="text-sm text-text-muted">{t("signaturesHint")}</p>
              {mailboxes.map((m) => {
                const html = signatures[m.id];
                return (
                  <div key={m.id} className="flex flex-col gap-1.5">
                    <span className="text-label text-text">{m.address}</span>
                    {html ? (
                      <SafeHtmlFrame
                        html={html}
                        title={t("signatureOf", { address: m.address })}
                        showImages
                      />
                    ) : (
                      <span className="text-sm text-text-muted">{t("noSignature")}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}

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
      {zohoOpen ? (
        <ZohoConnectDrawer
          target={{ kind: "personal" }}
          connect={connectZoho}
          onClose={() => setZohoOpen(false)}
        />
      ) : null}
    </>
  );
}
