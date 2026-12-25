"use client";

import { Check, PlayCircle, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { addDays } from "@/platform/dates";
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
  RadioGroup,
  useActionRunner,
} from "@/ui";

import {
  approveSparePartSchema,
  endIdlePeriodSchema,
  priceSparePartSchema,
  QUEUE_LIMIT,
} from "../schemas";
import type { QueuedIdle, QueuedPart } from "../service/queues";

export type Action = (values: unknown) => Promise<ActionResult<unknown>>;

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
export function IdleQueueScreen({
  items,
  ongoing = [],
  elevators,
  canConfirm,
  today,
  mailOrigins = {},
  actions,
}: {
  items: QueuedIdle[];
  /** Elevators stopped now (confirmed, begun, not ended): the "Stopped Now" column. */
  ongoing?: QueuedIdle[];
  elevators: Labels;
  canConfirm: boolean;
  /** The email a stop was reported from, by stop id, for its readers (M9 phase 5). */
  mailOrigins?: Record<string, ReactNode>;
  /** Today in Chisinau: the default "back in service" day. */
  today?: string;
  /**
   * `setBilling` is the "Exclude from billing" switch (CRM revision 1, remark 6);
   * `end` puts a stopped lift back in service (Max, 2026-12-14).
   */
  actions: { confirm: Action; reject: Action; setBilling?: Action; end?: Action };
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const [confirming, setConfirming] = useState<QueuedIdle | null>(null);
  const [rejecting, setRejecting] = useState<QueuedIdle | null>(null);
  const [ending, setEnding] = useState<QueuedIdle | null>(null);
  const canEnd = canConfirm && actions.end !== undefined && today !== undefined;
  // The return day ends the stop (exclusive): the day after it began at the earliest.
  const returnDay = (p: QueuedIdle) =>
    today !== undefined && today > p.from ? today : addDays(p.from, 1);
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
          {!p.affectsFee && !(canConfirm && actions.setBilling) ? (
            <Badge tone="neutral" className="ms-2">
              {t("queues.noFeeChange")}
            </Badge>
          ) : null}
        </>
      }
      note={p.note}
      reportedAt={p.reportedAt}
      extra={
        <>
          {mailOrigins[p.id] ? <p className="text-secondary">{mailOrigins[p.id]}</p> : null}
          {canConfirm && actions.setBilling ? (
            <StopStateChoice stop={p} code={code(p)} setBilling={actions.setBilling} />
          ) : null}
        </>
      }
      buttons={buttons}
    />
  );

  return (
    <>
      <PageHeader title={t("queues.idleTitle")} description={t("queues.idleDescription")} />
      {canConfirm ? null : <Alert tone="info">{t("queues.idleViewOnly")}</Alert>}
      {/* Both lists side by side so they can be checked together (Max, 2026-12-14). */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <QueueColumn
          id="to-confirm"
          title={t("queues.tabReported")}
          count={items.length}
          guideId="stops.queue"
        >
          <QueueList
            count={items.length}
            emptyTitle={t("queues.idleEmpty")}
            emptyHint={t("queues.idleEmptyHint")}
            label={t("queues.tabReported")}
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
                      data-guide="stops.confirm"
                    >
                      {t("queues.confirm")}
                    </Button>
                    <Button
                      data-guide="stops.reject"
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
        </QueueColumn>
        <QueueColumn id="stopped-now" title={t("queues.tabOpen")} count={ongoing.length}>
          <QueueList
            count={ongoing.length}
            emptyTitle={t("queues.openEmpty")}
            emptyHint={t("queues.openEmptyHint")}
            label={t("queues.tabOpen")}
          >
            {ongoing.map((p) =>
              row(
                p,
                canEnd ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    iconLeft={<PlayCircle />}
                    onClick={() => setEnding(p)}
                    data-guide="stops.back"
                  >
                    {t("idle.backTitle")}
                  </Button>
                ) : null,
              ),
            )}
          </QueueList>
        </QueueColumn>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={t("queues.confirmTitle", { code: code(confirming) })}
        description={t("queues.confirmDescription")}
        confirmLabel={t("queues.confirm")}
        guideId="stops.confirm-yes"
        onConfirm={async () => {
          if (!confirming) return;
          await run(() => actions.confirm({ idlePeriodId: confirming.id }), t("queues.confirmed"));
        }}
      />
      {ending && actions.end ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEnding(null)}
          formId="servicing-queue-back"
          title={`${t("idle.backTitle")} · ${code(ending)}`}
          description={t("queues.backDescription")}
          schema={endIdlePeriodSchema}
          defaults={{ idlePeriodId: ending.id, returnedOn: returnDay(ending), note: "" }}
          fields={[
            { name: "returnedOn", label: t("idle.returnedOn"), kind: "date", required: true },
            { name: "note", label: t("idle.note"), kind: "textarea" },
          ]}
          action={actions.end}
          success={t("idle.backSaved")}
          idempotent
        />
      ) : null}
      <ConfirmDialog
        guideId="stops.reject-yes"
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
  unpriced = [],
  elevators,
  canApprove,
  canOrder = false,
  canPrice = false,
  buyers = [],
  actions,
}: {
  items: QueuedPart[];
  /** Approved billable parts with no price yet (CRM revision 1, remark 2). */
  unpriced?: QueuedPart[];
  elevators: Labels;
  canApprove: boolean;
  /** May send the part to procurement (the switch shows only then). */
  canOrder?: boolean;
  /** May set the price of an approved part (the accountant). */
  canPrice?: boolean;
  /** Who can be responsible for buying (holders of procurement.manage). */
  buyers?: readonly { id: string; name: string }[];
  actions: { approve: Action; reject: Action; price?: Action };
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const [approving, setApproving] = useState<QueuedPart | null>(null);
  const [rejecting, setRejecting] = useState<QueuedPart | null>(null);
  const [pricing, setPricing] = useState<QueuedPart | null>(null);
  const buyerOptions = [...buyers]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((b) => ({ value: b.id, label: b.name }));
  const code = (p: QueuedPart | null) => (p ? (elevators[p.elevatorId]?.internalCode ?? "") : "");
  const qty = (p: QueuedPart) => t("queues.quantity", { qty: p.quantity, unit: p.unit });

  return (
    <>
      <PageHeader title={t("queues.partsTitle")} description={t("queues.partsDescription")} />
      {canApprove ? null : <Alert tone="info">{t("queues.partsViewOnly")}</Alert>}
      <QueueList
        count={items.length}
        emptyTitle={t("queues.partsEmpty")}
        emptyHint={t("queues.partsEmptyHint")}
        label={t("queues.partsTitle")}
        guideId="parts.queue"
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
                    data-guide="parts.approve"
                  >
                    {t("queues.approve")}
                  </Button>
                  <Button
                    data-guide="parts.reject"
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

      {unpriced.length > 0 ? (
        <QueueColumn id="awaiting-price" title={t("queues.awaitingPrice")} count={unpriced.length}>
          <QueueList
            count={unpriced.length}
            emptyTitle={t("queues.awaitingPrice")}
            emptyHint=""
            label={t("queues.awaitingPrice")}
          >
            {unpriced.map((p) => (
              <QueueRow
                key={p.id}
                elevatorId={p.elevatorId}
                elevator={elevators[p.elevatorId]}
                main={
                  <>
                    <span className="font-medium text-text">{p.partName}</span>
                    <span className="text-text-muted numeric"> × {qty(p)}</span>
                    <span className="text-text-muted">
                      {" · "}
                      <DateText value={p.installedOn} />
                    </span>
                    <Badge tone="warning" className="ms-2">
                      {t("queues.priceNeeded")}
                    </Badge>
                  </>
                }
                reportedAt={p.requestedAt}
                buttons={
                  canPrice && actions.price ? (
                    <Button
                      data-guide="parts.set-price"
                      size="sm"
                      variant="secondary"
                      onClick={() => setPricing(p)}
                    >
                      {t("queues.setPrice")}
                    </Button>
                  ) : null
                }
              />
            ))}
          </QueueList>
        </QueueColumn>
      ) : null}

      {pricing && actions.price ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setPricing(null)}
          formId="price-part"
          title={t("queues.setPriceTitle")}
          intro={t("queues.approveIntro", {
            part: pricing.partName,
            qty: qty(pricing),
            code: code(pricing),
          })}
          schema={priceSparePartSchema}
          defaults={{ sparePartId: pricing.id, unitPriceBani: null }}
          fields={[
            { name: "unitPriceBani", label: t("part.unitPrice"), kind: "money", required: true },
          ]}
          action={actions.price}
          success={t("queues.priced")}
          idempotent
        />
      ) : null}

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
            assigneeId: null,
            referenceUrl: "",
            fileIds: [],
          }}
          fields={[
            {
              name: "unitPriceBani",
              label: t("part.unitPrice"),
              kind: "money",
              hint: approving.billable ? t("queues.priceLater") : undefined,
            },
            ...(canOrder
              ? [
                  {
                    name: "orderThroughProcurement",
                    label: t("queues.orderThroughProcurement"),
                    kind: "checkbox" as const,
                  },
                  {
                    name: "assigneeId",
                    label: t("queues.responsible"),
                    kind: "select" as const,
                    options: buyerOptions,
                    when: (v: Record<string, unknown>) => v.orderThroughProcurement === true,
                  },
                  {
                    name: "referenceUrl",
                    label: t("queues.referenceUrl"),
                    hint: t("queues.referenceUrlHint"),
                    when: (v: Record<string, unknown>) => v.orderThroughProcurement === true,
                  },
                  {
                    name: "fileIds",
                    label: t("queues.orderFiles"),
                    kind: "files" as const,
                    upload: {
                      purpose: "servicing.media",
                      accept: "image/*,video/*,.pdf",
                      maxFiles: 10,
                    },
                    when: (v: Record<string, unknown>) => v.orderThroughProcurement === true,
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
        guideId="parts.reject-yes"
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

/**
 * The stop's state, which decides its billing (revise_2, Max 2026-12-15):
 * Broken takes the stopped days off the fee, Out of Service bills the month in
 * full. The default follows the stop's reason. Only the Head of Servicing sees
 * it; the service checks again. Also used on the Elevator Board.
 */
export function StopStateChoice({
  stop,
  code,
  setBilling,
}: {
  stop: { id: string; affectsFee: boolean };
  code: string;
  setBilling: Action;
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const [busy, setBusy] = useState(false);
  return (
    <RadioGroup<"broken" | "out">
      orientation="horizontal"
      data-guide="stops.state"
      aria-label={t("queues.stopState", { code })}
      value={stop.affectsFee ? "broken" : "out"}
      disabled={busy}
      options={[
        { value: "broken", label: t("queues.stateBroken") },
        { value: "out", label: t("queues.stateOut") },
      ]}
      onValueChange={async (value) => {
        const excluded = value === "broken";
        if (excluded === stop.affectsFee) return;
        setBusy(true);
        try {
          await run(
            () => setBilling({ idlePeriodId: stop.id, excluded }),
            excluded ? t("queues.billingExcluded") : t("queues.billingIncluded"),
          );
        } catch {
          // The runner already showed the problem; the choice keeps the stored value.
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

/** One titled list of the stops page, with its count; `id` lets links jump to it. */
function QueueColumn({
  id,
  title,
  count,
  guideId,
  children,
}: {
  id: string;
  title: string;
  count: number;
  guideId?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-guide={guideId}
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <h2 id={`${id}-title`} className="flex items-center gap-2 text-card-title text-text">
        {title}
        <Badge tone="neutral">{count}</Badge>
      </h2>
      {children}
    </section>
  );
}

function QueueList({
  count,
  emptyTitle,
  emptyHint,
  label,
  guideId,
  children,
}: {
  count: number;
  emptyTitle: string;
  emptyHint: string;
  label: string;
  guideId?: string;
  children: ReactNode;
}) {
  const t = useTranslations("servicing");
  if (count === 0) {
    return (
      <Card data-guide={guideId}>
        <EmptyState title={emptyTitle} description={emptyHint} />
      </Card>
    );
  }
  return (
    <>
      {count >= QUEUE_LIMIT ? (
        <Alert tone="info">{t("queues.truncated", { n: QUEUE_LIMIT })}</Alert>
      ) : null}
      <Card padding="none" data-guide={guideId}>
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
  extra,
  buttons,
}: {
  elevatorId: string;
  elevator: QueueElevator | undefined;
  main: ReactNode;
  note?: string | null;
  reportedAt: string;
  /** A control under the text, such as the billing switch. */
  extra?: ReactNode;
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
        {extra ? <div className="pt-1">{extra}</div> : null}
      </div>
      {buttons ? <div className="flex gap-1">{buttons}</div> : null}
    </li>
  );
}
