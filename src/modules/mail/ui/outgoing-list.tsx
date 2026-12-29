"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Button, Card, ConfirmDialog, DateText, useRefreshWhile } from "@/ui";

import type { OutgoingEntry } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

/** Reasons a message was not sent; anything else reads as "unknown". */
const SEND_ERRORS = [
  "invalid_grant",
  "refused",
  "too_large",
  "file_unavailable",
  "source_gone",
  "mailbox_inactive",
  "unavailable",
  "rate_limited",
  "bad_response",
  "imap_off",
  "unconfirmed",
] as const;
type SendError = (typeof SEND_ERRORS)[number];
const isSendError = (code: string | null): code is SendError =>
  (SEND_ERRORS as readonly string[]).includes(code ?? "");

/**
 * Messages written here that the synced mail doesn't show yet: being sent,
 * just sent, or not sent, with the reason and what to do. The page refreshes
 * while something is on its way.
 */
export function OutgoingList({
  items,
  canWork,
  retry,
  discard,
}: {
  items: OutgoingEntry[];
  canWork: boolean;
  retry: MailAction;
  discard: MailAction;
}) {
  const t = useTranslations("mail.outgoing");
  const { busy, run } = useMailAction();
  const [discarding, setDiscarding] = useState<OutgoingEntry | null>(null);
  useRefreshWhile(items.some((i) => i.status !== "failed" && i.refused.length === 0));
  if (items.length === 0) return null;

  return (
    <Card padding="none">
      <ul aria-label={t("title")} className="flex flex-col divide-y divide-border">
        {items.map((i) => (
          <li key={i.id} className="text-sm flex flex-col gap-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  i.status === "failed" ? "danger" : i.status === "sent" ? "success" : "neutral"
                }
              >
                {t(`status.${i.status}`)}
              </Badge>
              <span className="min-w-0 truncate font-medium">{i.to.join(", ")}</span>
              <DateText
                value={i.requestedAt}
                format="list"
                className="text-xs ms-auto text-text-muted"
              />
            </div>
            <p className="truncate text-text-muted">
              {i.subject || t("noSubject")}
              {i.snippet ? ` - ${i.snippet}` : ""}
            </p>
            {i.refused.length > 0 ? (
              <p className="text-danger">{t("notTo", { addresses: i.refused.join(", ") })}</p>
            ) : null}
            {i.status === "failed" ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-danger">
                  {t(`errors.${isSendError(i.errorCode) ? i.errorCode : "unknown"}`)}
                </span>
                {canWork ? (
                  <span className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void run(retry, { outgoingId: i.id })}
                    >
                      {t("retry")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setDiscarding(i)}
                    >
                      {t("discard")}
                    </Button>
                  </span>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => {
          if (!open) setDiscarding(null);
        }}
        title={t("discardTitle")}
        description={t("discardBody")}
        confirmLabel={t("discard")}
        tone="danger"
        onConfirm={async () => {
          if (discarding) await run(discard, { outgoingId: discarding.id });
        }}
      />
    </Card>
  );
}
