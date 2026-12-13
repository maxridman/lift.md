"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { useSearchParams } from "next/navigation";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  EmptyState,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  Tabs,
  useActionRunner,
} from "@/ui";

import { approveSparePartSchema, QUEUE_LIMIT } from "../schemas";
import type { QueuedIdle, QueuedPart } from "../service/queues";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** What the page tells the queue about each elevator (from the register). */
export interface QueueElevator {
  internalCode: string;
  address: string;
  clientName: string | null;
}

type Labels = Record<string, QueueElevator>;

/**
 * The Head of Servicing's queues (M2 phase 4): stops reported from the
 * field, to confirm or reject, and requested parts, to approve (with a
 * price) or reject. Nothing reaches billing before this. The buttons show
 * only with the permission; the services check again.
 */
export type IdleTab = "reported" | "open";

export function IdleQueueScreen({
  tab = "reported",
  items,
  ongoing = [],
  elevators,
  canConfirm,
  actions,
}: {
  tab?: IdleTab;
  items: QueuedIdle[];
  /** Elevators stopped now (confirmed, begun, not ended): the "Stopped Now" tab. */
  ongoing?: QueuedIdle[];
  elevators: Labels;
  canConfirm: boolean;
  actions: { confirm: Action; reject: Action };
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [confirming, setConfirming] = useState<QueuedIdle | null>(null);
  const [rejecting, setRejecting] = useState<QueuedIdle | null>(null);
  const code = (p: QueuedIdle | null) => (p ? (elevators[p.elevatorId]?.internalCode ?? "") : "");
  const reason = (r: string) => (t.has(`idleReasons.${r}`) ? t(`idleReasons.${r}` as never) : r);

  const row = (p: QueuedIdle, buttons: ReactNode) => (
    <QueueRow
      key={p.id}
      elevatorId={p.elevatorId}
      elevator={elevators[p.elevatorId]}
      main={
        <>
          <span className="font-medium text-text">{reason(p.reason)}</span>
          <span className="text-text-muted">
            {" · "}
            <DateText value={p.from} /> –{" "}
            {p.until ? (
              <DateText value={p.until} />
            ) : (
              <span className="text-warning">{t("history.ongoing")}</span>
            )}
          </span>
          {!p.affectsFee ? (
            <Badge tone="neutral" className="ms-2">
              {t("queues.noFeeChange")}
            </Badge>
          ) : null}
        </>
      }
      note={p.note}
      reportedAt={p.reportedAt}
      buttons={buttons}
    />
  );

  return (
    <>
      <PageHeader title={t("queues.idleTitle")} description={t("queues.idleDescription")} />
      <Tabs<IdleTab>
        value={tab}
        onValueChange={(v) => {
          const params = new URLSearchParams(searchParams.toString());
          if (v === "reported") params.delete("tab");
          else params.set("tab", v);
          const query = params.toString();
          router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
        }}
        items={[
          {
            value: "reported",
            label: t("queues.tabReported"),
            count: items.length,
            content: (
              <QueueList
                count={items.length}
                emptyTitle={t("queues.idleEmpty")}
                emptyHint={t("queues.idleEmptyHint")}
                label={t("queues.idleTitle")}
              >
                {items.map((p) =>
                  row(
                    p,
                    canConfirm ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          iconLeft={<Check />}
                          onClick={() => setConfirming(p)}
                        >
                          {t("queues.confirm")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          iconLeft={<X />}
                          onClick={() => setRejecting(p)}
                        >
                          {t("queues.reject")}
                        </Button>
                      </>
                    ) : null,
                  ),
                )}
              </QueueList>
            ),
          },
          {
            value: "open",
            label: t("queues.tabOpen"),
            count: ongoing.length,
            content: (
              <QueueList
                count={ongoing.length}
                emptyTitle={t("queues.openEmpty")}
                emptyHint={t("queues.openEmptyHint")}
                label={t("queues.tabOpen")}
              >
                {ongoing.map((p) => row(p, null))}
              </QueueList>
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={t("queues.confirmTitle", { code: code(confirming) })}
        description={t("queues.confirmDescription")}
        confirmLabel={t("queues.confirm")}
        onConfirm={async () => {
          if (!confirming) return;
          await run(() => actions.confirm({ idlePeriodId: confirming.id }), t("queues.confirmed"));
        }}
      />
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={t("queues.rejectIdleTitle", { code: code(rejecting) })}
        description={t("queues.rejectDescription")}
        confirmLabel={t("queues.reject")}
        tone="danger"
        requireReason
        onConfirm={async (why) => {
          if (!rejecting) return;
          await run(
            () => actions.reject({ idlePeriodId: rejecting.id, reason: why }),
            t("queues.rejected"),
          );
        }}
      />
    </>
  );
}

export function PartsQueueScreen({
  items,
  elevators,
  canApprove,
  canOrder = false,
  actions,
}: {
  items: QueuedPart[];
  elevators: Labels;
  canApprove: boolean;
  /** May send the part to procurement (the switch shows only then). */
  canOrder?: boolean;
  actions: { approve: Action; reject: Action };
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const [approving, setApproving] = useState<QueuedPart | null>(null);
  const [rejecting, setRejecting] = useState<QueuedPart | null>(null);
  const code = (p: QueuedPart | null) => (p ? (elevators[p.elevatorId]?.internalCode ?? "") : "");
  const qty = (p: QueuedPart) => t("queues.quantity", { qty: p.quantity, unit: p.unit });

  return (
    <>
      <PageHeader title={t("queues.partsTitle")} description={t("queues.partsDescription")} />
      <QueueList
        count={items.length}
        emptyTitle={t("queues.partsEmpty")}
        emptyHint={t("queues.partsEmptyHint")}
        label={t("queues.partsTitle")}
      >
        {items.map((p) => (
          <QueueRow
            key={p.id}
            elevatorId={p.elevatorId}
            elevator={elevators[p.elevatorId]}
            main={
              <>
                <span className="font-medium text-text">{p.partName}</span>
                {p.partCode ? (
                  <span className="text-text-muted numeric"> ({p.partCode})</span>
                ) : null}
                <span className="text-text-muted numeric"> × {qty(p)}</span>
                <span className="text-text-muted">
                  {" · "}
                  <DateText value={p.installedOn} />
                </span>
                <span className="ms-2">
                  {p.unitPriceBani !== null ? (
                    <MoneyText bani={p.unitPriceBani} />
                  ) : canApprove ? (
                    <span className="text-secondary text-text-muted">{t("queues.noPrice")}</span>
                  ) : null}
                </span>
                {!p.billable ? (
                  <Badge tone="neutral" className="ms-2">
                    {t("queues.notBillable")}
                  </Badge>
                ) : null}
              </>
            }
            reportedAt={p.requestedAt}
            buttons={
              canApprove ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    iconLeft={<Check />}
                    onClick={() => setApproving(p)}
                  >
                    {t("queues.approve")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconLeft={<X />}
                    onClick={() => setRejecting(p)}
                  >
                    {t("queues.reject")}
                  </Button>
                </>
              ) : null
            }
          />
        ))}
      </QueueList>

      {approving ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setApproving(null)}
          formId="approve-part"
          title={t("queues.approveTitle")}
          intro={t("queues.approveIntro", {
            part: approving.partName,
            qty: qty(approving),
            code: code(approving),
          })}
          schema={approveSparePartSchema}
          defaults={{
            sparePartId: approving.id,
            unitPriceBani: approving.unitPriceBani,
            orderThroughProcurement: canOrder,
          }}
          fields={[
            {
              name: "unitPriceBani",
              label: t("part.unitPrice"),
              kind: "money",
              required: approving.billable,
            },
            ...(canOrder
              ? [
                  {
                    name: "orderThroughProcurement",
                    label: t("queues.orderThroughProcurement"),
                    kind: "checkbox" as const,
                  },
                ]
              : []),
          ]}
          action={actions.approve}
          success={t("queues.approved")}
          idempotent
        />
      ) : null}
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={t("queues.rejectPartTitle", { code: code(rejecting) })}
        description={t("queues.rejectDescription")}
        confirmLabel={t("queues.reject")}
        tone="danger"
        requireReason
        onConfirm={async (why) => {
          if (!rejecting) return;
          await run(
            () => actions.reject({ sparePartId: rejecting.id, reason: why }),
            t("queues.rejected"),
          );
        }}
      />
    </>
  );
}

function QueueList({
  count,
  emptyTitle,
  emptyHint,
  label,
  children,
}: {
  count: number;
  emptyTitle: string;
  emptyHint: string;
  label: string;
  children: ReactNode;
}) {
  const t = useTranslations("servicing");
  if (count === 0) {
    return (
      <Card>
        <EmptyState title={emptyTitle} description={emptyHint} />
      </Card>
    );
  }
  return (
    <>
      {count >= QUEUE_LIMIT ? (
        <Alert tone="info">{t("queues.truncated", { n: QUEUE_LIMIT })}</Alert>
      ) : null}
      <Card padding="none">
        <ul className="divide-y divide-border" aria-label={label}>
          {children}
        </ul>
      </Card>
    </>
  );
}

function QueueRow({
  elevatorId,
  elevator,
  main,
  note,
  reportedAt,
  buttons,
}: {
  elevatorId: string;
  elevator: QueueElevator | undefined;
  main: ReactNode;
  note?: string | null;
  reportedAt: string;
  buttons: ReactNode;
}) {
  const t = useTranslations("servicing");
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
      data-testid="queue-row"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-secondary">
          <Link
            href={`/register/elevators/${elevatorId}`}
            className="font-medium text-text numeric hover:text-primary hover:underline"
          >
            {elevator?.internalCode ?? t("queues.elevator")}
          </Link>
          {elevator ? (
            <span className="text-text-muted">
              {" · "}
              {elevator.address}
              {elevator.clientName ? ` · ${elevator.clientName}` : ""}
            </span>
          ) : null}
        </span>
        <span className="text-body">{main}</span>
        {note ? <span className="text-secondary text-text-muted">{note}</span> : null}
        <span className="text-secondary text-text-muted">
          {t("queues.reportedAt")} <DateText value={reportedAt} format="datetime" />
        </span>
      </div>
      {buttons ? <div className="flex gap-1">{buttons}</div> : null}
    </li>
  );
}
