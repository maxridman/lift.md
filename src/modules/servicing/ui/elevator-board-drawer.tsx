"use client";

import { Check, PlayCircle, Plus, Power, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Button,
  ConfirmDialog,
  DateText,
  Drawer,
  MonthStrip,
  StatusBadge,
  useActionRunner,
} from "@/ui";

import { type BoardRow, type BoardStop, stopKind } from "../board";
import { type Action, StopStateChoice } from "./queue-screens";
import { useStripPeriods } from "./strip-periods";

export type BoardFormKind = "out" | "add" | "back";

export interface BoardMonthView {
  /** "2026-12" */
  month: string;
  /** "December 2026", in the reader's language. */
  label: string;
  daysInMonth: number;
  lastDay: number | null;
}

/** Days of a stop inside the month, for its line ("3 d"). */
function stopDays(s: BoardStop, row: BoardRow) {
  const p = row.periods.find((x) => x.stopId === s.id);
  return p ? p.toDay - p.fromDay + 1 : 0;
}

function StopLine({
  stop,
  row,
  canConfirm,
  actions,
  onReject,
}: {
  stop: BoardStop;
  row: BoardRow;
  canConfirm: boolean;
  actions: { confirm: Action; setBilling: Action };
  onReject: (s: BoardStop) => void;
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const reason = (r: string) => (t.has(`idleReasons.${r}`) ? t(`idleReasons.${r}` as never) : r);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3 first:border-t-0">
      <span
        aria-hidden="true"
        className={
          stopKind(stop) === "broken"
            ? "size-2.5 shrink-0 rounded-full bg-danger-solid"
            : "size-2.5 shrink-0 rounded-full bg-stationary-solid"
        }
      />
      <span className="min-w-40 flex-1">
        <span className="block font-medium">
          {reason(stop.reason)} · <DateText value={stop.from} /> –{" "}
          {stop.until ? (
            <DateText value={stop.until} />
          ) : (
            <span className="text-warning">{t("board.stillStopped")}</span>
          )}{" "}
          <span className="font-normal text-text-muted numeric">
            ({t("board.tileDays", { n: stopDays(stop, row) })})
          </span>
        </span>
        <span className="block text-secondary text-text-muted">
          {stop.note ? `${stop.note} · ` : ""}
          {stop.status === "confirmed" ? t("board.confirmedStop") : t("board.toConfirm")}
        </span>
      </span>
      {canConfirm && stop.status === "confirmed" ? (
        <StopStateChoice stop={stop} code={row.code} setBilling={actions.setBilling} />
      ) : null}
      {canConfirm && stop.status === "reported" ? (
        <span className="flex gap-1">
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Check />}
            data-guide="board.confirm"
            onClick={() =>
              run(() => actions.confirm({ idlePeriodId: stop.id }), t("queues.confirmed")).catch(
                () => undefined,
              )
            }
          >
            {t("queues.confirm")}
          </Button>
          <Button size="sm" variant="ghost" iconLeft={<X />} onClick={() => onReject(stop)}>
            {t("queues.reject")}
          </Button>
        </span>
      ) : null}
    </li>
  );
}

/**
 * One elevator on the Elevator Board (ADR-077): its state, the month strip,
 * every stop of the month with its "Exclude from billing" switch and, for a
 * reported one, Confirm or Reject; the forms open from the footer.
 */
export function ElevatorBoardDrawer({
  row,
  view,
  canWrite,
  canConfirm,
  actions,
  onClose,
  onForm,
}: {
  row: BoardRow;
  view: BoardMonthView;
  canWrite: boolean;
  canConfirm: boolean;
  actions: { confirm: Action; reject: Action; setBilling: Action };
  onClose: () => void;
  onForm: (kind: BoardFormKind) => void;
}) {
  const t = useTranslations("servicing");
  const run = useActionRunner();
  const [rejecting, setRejecting] = useState<BoardStop | null>(null);
  const stripPeriods = useStripPeriods();
  const reason = (r: string) => (t.has(`idleReasons.${r}`) ? t(`idleReasons.${r}` as never) : r);

  const footer = canWrite ? (
    <span className="flex w-full flex-wrap justify-between gap-2">
      <Button
        data-guide="board.add"
        variant="secondary"
        iconLeft={<Plus />}
        onClick={() => onForm("add")}
      >
        {t("board.addPeriod")}
      </Button>
      {row.current ? (
        <Button data-guide="board.back" iconLeft={<PlayCircle />} onClick={() => onForm("back")}>
          {t("board.backIn")}
        </Button>
      ) : (
        <Button
          data-guide="board.out"
          variant="danger"
          iconLeft={<Power />}
          onClick={() => onForm("out")}
        >
          {t("board.setOut")}
        </Button>
      )}
    </span>
  ) : undefined;

  return (
    <>
      <Drawer
        open
        onOpenChange={(o) => (o ? undefined : onClose())}
        title={`${row.code}${row.entrance ? ` · ${row.entrance}` : ""}`}
        description={`${row.address}, ${row.locality} · ${row.clientName}`}
        footer={footer}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col items-start gap-1">
            <StatusBadge domain="elevatorService" status={row.state} size="md" />
            {row.current ? (
              <span className="text-secondary text-text-muted">
                {reason(row.current.reason)} · <DateText value={row.current.from} />
              </span>
            ) : null}
            <Link
              href={`/register/elevators/${row.id}`}
              className="text-secondary text-primary hover:underline"
            >
              {row.code}
            </Link>
          </div>
          <div className="flex flex-col gap-2">
            <span className="flex flex-wrap justify-between gap-2 text-label">
              <span className="font-medium">{view.label}</span>
              <span className="text-text-muted numeric">
                {t("board.stoppedDays", { n: row.stoppedDays })} ·{" "}
                {t("board.excludedDays", { n: row.excludedDays })}
              </span>
            </span>
            <MonthStrip
              size="md"
              daysInMonth={view.daysInMonth}
              lastDay={view.lastDay}
              periods={stripPeriods(row)}
              label={t("board.stripLabel", {
                month: view.label,
                stopped: row.stoppedDays,
                excluded: row.excludedDays,
              })}
            />
            <span className="flex justify-between text-secondary text-text-subtle numeric">
              <span>01</span>
              <span>15</span>
              <span>{view.daysInMonth}</span>
            </span>
          </div>
          <section aria-label={t("board.stopsOf", { code: row.code })}>
            <h3 className="mb-1 font-medium">{t("board.stops")}</h3>
            {row.stops.length === 0 ? (
              <p className="text-text-muted">{t("board.noStops")}</p>
            ) : (
              <ul className="flex flex-col">
                {row.stops.map((s) => (
                  <StopLine
                    key={s.id}
                    stop={s}
                    row={row}
                    canConfirm={canConfirm}
                    actions={actions}
                    onReject={setRejecting}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </Drawer>
      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={t("queues.rejectIdleTitle", { code: row.code })}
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
