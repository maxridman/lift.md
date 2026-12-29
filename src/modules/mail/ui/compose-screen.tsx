"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { useRouter } from "@/i18n/navigation";
import { Alert, Card, Field, PageHeader, Select } from "@/ui";

import { senderText } from "../engine/mailbox-name";
import { ComposeForm, type SendAction } from "./compose-form";
import type { ComposeDraft, ComposeSender } from "./types";

const NEW: ComposeDraft = {
  kind: "new",
  sourceMessageId: null,
  to: [],
  cc: [],
  subject: "",
  forward: [],
};

/** A new message (ADR-065), from any address this user writes from. */
export function MailComposeScreen({
  senders,
  mailboxId,
  canAttach,
  send,
}: {
  senders: ComposeSender[];
  mailboxId: string | null;
  canAttach: boolean;
  send: SendAction;
}) {
  const t = useTranslations("mail.compose");
  const tn = useTranslations("nav");
  const router = useRouter();
  const [from, setFrom] = useState(mailboxId);
  const sender = senders.find((s) => s.mailboxId === from) ?? senders[0];
  const back = () => router.push(sender ? `/mail?mailbox=${sender.mailboxId}` : "/mail");

  return (
    <>
      <PageHeader
        title={t("title.new")}
        breadcrumbs={[{ label: tn("mail"), href: "/mail" }, { label: t("title.new") }]}
      />
      {sender ? (
        <Card>
          <div className="flex flex-col gap-4">
            {senders.length > 1 ? (
              <Field label={t("sender")}>
                <Select
                  value={sender.mailboxId}
                  options={senders.map((s) => ({
                    value: s.mailboxId,
                    label: senderText(s),
                  }))}
                  onChange={(value) => {
                    if (value) setFrom(value);
                  }}
                />
              </Field>
            ) : null}
            <ComposeForm
              sender={sender}
              draft={NEW}
              canAttach={canAttach}
              send={send}
              onSent={back}
              onCancel={back}
            />
          </div>
        </Card>
      ) : (
        <Alert tone="info" title={t("noSender")} />
      )}
    </>
  );
}
