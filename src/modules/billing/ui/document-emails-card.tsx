"use client";

import { Mail } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  StatusBadge,
  useActionRunner,
  useIdempotencyKey,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { DocumentEmail, DocumentSendRow } from "../service/send";
import { plainTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Documents to clients by email (M8 phase 4, ADR-061): the sent-mail log of
 * a month's or one statement's invoices, and "Send" with
 * `billing.email.send`. For a month the dialog shows what goes and what
 * waits, from the page's preview; the service decides again when it runs.
 */
export function DocumentEmailsCard({
  emails,
  target,
  preview,
  send,
}: {
  emails: DocumentEmail[];
  /** What "Send" sends: the month's invoices or one statement's. */
  target: { month: string } | { statementId: string };
  /** For a month: each invoice with its recipients or why it waits. */
  preview?: DocumentSendRow[];
  send?: Action;
}) {
  const t = useTranslations("billing.documentEmails");
  const run = useActionRunner();
  const key = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const [state, setState] = useTableUrlState(plainTableDef, "m");
  const forMonth = "month" in target;
  const ready = preview?.filter((r) => !r.skip) ?? [];
  const waiting = preview?.filter((r) => r.skip) ?? [];
  const addresses = ready.reduce((n, r) => n + r.recipients.length, 0);
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<DocumentEmail>[] = [
    {
      id: "createdAt",
      header: t("sentAt"),
      nowrap: true,
      sortValue: (e) => e.sentAt ?? e.createdAt,
      cell: (e) => <DateText value={e.sentAt ?? e.createdAt} format="datetime" />,
    },
    {
      id: "to",
      header: t("to"),
      card: "title",
      sortValue: (e) => e.recipient,
      cell: (e) => e.recipient,
    },
    {
      id: "reference",
      header: t("reference"),
      nowrap: true,
      sortValue: (e) => e.reference,
      cell: (e) => e.reference ?? "—",
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (e) => statusLabel("delivery", e.status),
      cell: (e) => <StatusBadge domain="delivery" status={e.status} />,
    },
    {
      id: "attempts",
      header: t("attempts"),
      align: "end",
      sortValue: (e) => e.attempts,
      cell: (e) => e.attempts,
    },
  ];
  return (
    <Card
      title={t("title")}
      actions={
        send ? (
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Mail />}
            disabled={forMonth && ready.length === 0}
            onClick={() => setOpen(true)}
          >
            {forMonth ? t("sendMonth") : t("sendOne")}
          </Button>
        ) : null
      }
    >
      {forMonth && waiting.length > 0 ? (
        <Alert tone="info" title={t("skippedTitle", { count: waiting.length })}>
          <ul className="flex flex-col gap-1">
            {waiting.slice(0, 20).map((r) => (
              <li key={r.invoiceId}>
                {r.client} · {r.reference}: {t(`reasons.${r.skip!}`)}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <DataTable
        tableId="billing-document-emails"
        label={t("title")}
        columns={columns}
        rows={emails}
        getRowId={(e) => e.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
      {send ? (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title={forMonth ? t("sendMonthTitle") : t("sendOneTitle")}
          description={
            forMonth
              ? [
                  t("sendMonthDescription", { ready: ready.length, emails: addresses }),
                  // Who gets it, so a wrong contact address is seen before it goes.
                  t("recipientsList", {
                    addresses:
                      ready
                        .flatMap((r) => r.recipients)
                        .slice(0, 30)
                        .join(", ") + (addresses > 30 ? ", …" : ""),
                  }),
                ].join(" ")
              : t("sendOneDescription")
          }
          confirmLabel={t("send")}
          onConfirm={async () => {
            await run(() => send(key.withKey(target)), t("done"));
            key.renew();
          }}
        />
      ) : null}
    </Card>
  );
}
