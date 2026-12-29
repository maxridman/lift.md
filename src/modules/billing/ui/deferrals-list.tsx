"use client";

import { Check, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  type BadgeTone,
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { DeferralStatus } from "../db/schema";
import type { Deferral } from "../service/deferrals";
import { deferralTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const TONE: Record<DeferralStatus, BadgeTone> = {
  requested: "warning",
  approved: "success",
  rejected: "neutral",
};

/**
 * Due date deferrals (CRM revision 2 PR H, ADR-085): the requests waiting
 * for a decision first, then the history. `billing.deferral.approve`
 * approves (an optional note) or rejects (a reason); the service checks
 * again.
 */
export function DeferralsList({
  deferrals,
  clients,
  canApprove,
  decide,
}: {
  deferrals: readonly Deferral[];
  /** Client names by id. */
  clients: Record<string, string>;
  canApprove: boolean;
  decide: Action;
}) {
  const t = useTranslations("billing.deferrals");
  const tr = useTranslations("billing.receivables");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(deferralTableDef, "d");
  const [deciding, setDeciding] = useState<{
    row: Deferral;
    decision: "approved" | "rejected";
  } | null>(null);
  const rows = deferrals.toSorted(
    (a, b) => Number(b.status === "requested") - Number(a.status === "requested"),
  );

  const columns: SortableColumn<Deferral>[] = [
    {
      id: "item",
      header: tr("item"),
      hideable: false,
      card: "title",
      sortValue: (d) => d.itemLabel,
      cell: (d) =>
        d.statementId ? (
          <Link href={`/billing/statements/${d.statementId}`} className="font-medium underline">
            {tr("statementItem", { number: d.itemLabel ?? "—" })}
          </Link>
        ) : (
          <span className="font-medium">{d.itemLabel ?? "—"}</span>
        ),
    },
    {
      id: "client",
      header: tr("client"),
      card: "subtitle",
      sortValue: (d) => clients[d.clientId],
      cell: (d) => clients[d.clientId] ?? "—",
    },
    {
      id: "dates",
      header: t("dates"),
      nowrap: true,
      sortValue: (d) => d.toDue,
      cell: (d) => (
        <span className="flex items-center gap-1">
          <DateText value={d.fromDue} />
          <span aria-hidden>→</span>
          <span className="sr-only">{t("to")}</span>
          <DateText value={d.toDue} />
        </span>
      ),
    },
    {
      id: "reason",
      header: t("reason"),
      sortValue: (d) => d.reason,
      cell: (d) => (
        <span className="flex flex-col gap-0.5">
          <span>{d.reason}</span>
          {d.decisionNote ? (
            <span className="text-secondary text-text-muted">
              {t("note", { note: d.decisionNote })}
            </span>
          ) : null}
          {d.fileId ? (
            <a
              href={`/api/v1/files/${d.fileId}`}
              className="inline-flex items-center gap-1 text-primary underline"
            >
              <Paperclip aria-hidden className="size-3.5" />
              {t("clientRequest")}
            </a>
          ) : null}
        </span>
      ),
    },
    {
      id: "requestedAt",
      header: t("requestedAt"),
      nowrap: true,
      sortValue: (d) => d.requestedAt,
      cell: (d) => <DateText value={d.requestedAt} format="list" />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (d) => t(`statuses.${d.status}`),
      cell: (d) => <Badge tone={TONE[d.status]}>{t(`statuses.${d.status}`)}</Badge>,
    },
    {
      id: "actions",
      header: t("decide"),
      hideable: false,
      sortable: false,
      cell: (d) =>
        canApprove && d.status === "requested" ? (
          <span className="flex flex-wrap gap-1">
            <Button
              variant="ghost"
              size="sm"
              iconLeft={<Check />}
              onClick={() => setDeciding({ row: d, decision: "approved" })}
            >
              {t("approve")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              iconLeft={<X />}
              onClick={() => setDeciding({ row: d, decision: "rejected" })}
            >
              {t("reject")}
            </Button>
          </span>
        ) : null,
    },
  ];

  const pending = deferrals.filter((d) => d.status === "requested").length;
  const rejecting = deciding?.decision === "rejected";
  return (
    <>
      <div>
        <h2 className="text-card-title text-text">{t("title")}</h2>
        <p className="text-secondary text-text-muted">
          {pending ? t("pending", { n: pending }) : t("hint")}
        </p>
      </div>
      <DataTable
        tableId="billing-deferrals"
        label={t("title")}
        columns={columns}
        rows={rows}
        getRowId={(d) => d.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("none") }}
      />
      <ConfirmDialog
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={rejecting ? t("rejectTitle") : t("approveTitle")}
        description={rejecting ? t("rejectDescription") : t("approveDescription")}
        confirmLabel={rejecting ? t("reject") : t("approve")}
        tone={rejecting ? "danger" : "primary"}
        requireReason={rejecting}
        askReason={!rejecting}
        onConfirm={async (reason) => {
          const target = deciding;
          if (!target) return;
          await run(
            () =>
              decide({
                id: target.row.id,
                version: target.row.version,
                decision: target.decision,
                note: reason ?? null,
              }),
            target.decision === "approved" ? t("approved") : t("rejected"),
          );
        }}
      />
    </>
  );
}
