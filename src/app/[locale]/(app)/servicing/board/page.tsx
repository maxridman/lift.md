import { listElevatorTable, REGISTER_TABLE_CAP } from "@/modules/register";
import {
  type BoardElevator,
  boardMonth,
  boardRows,
  listIdlePeriodsInMonth,
} from "@/modules/servicing";
import {
  ElevatorBoardScreen,
  type ElevatorBoardQuery,
} from "@/modules/servicing/ui/elevator-board";
import { can } from "@/platform/actor";
import { formatMonth, previousMonth, todayInChisinau, type UiLocale } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { servicingReader } from "../_lib";
import {
  backInServiceAction,
  confirmIdleAction,
  rejectIdleAction,
  reportStoppedAction,
  setIdleBillingAction,
} from "../actions";

export const dynamic = "force-dynamic";

/** Months offered in the month picker: this one and the eleven before it. */
const MONTHS_BACK = 12;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const STATES = ["in_service", "out_broken", "out_other", "to_confirm"] as const;

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function readQuery(sp: Search): ElevatorBoardQuery {
  const state = one(sp.state);
  return {
    view: one(sp.view) === "board" ? "board" : "list",
    state: (STATES as readonly string[]).includes(state)
      ? (state as ElevatorBoardQuery["state"])
      : null,
    q: one(sp.q).slice(0, 200),
    group: one(sp.group) === "address" ? "address" : "client",
    city: one(sp.city).slice(0, 200) || null,
  };
}

/**
 * Servicing > Elevator Board (ADR-077): every elevator under a maintenance
 * contract with its state and the month's stops, for the Head of Servicing.
 */
export default async function ElevatorBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Search>;
}) {
  const { locale } = await params;
  const actor = await servicingReader(locale);
  const sp = await searchParams;
  const db = getDb();
  const today = todayInChisinau(new Date());
  const thisMonth = today.slice(0, 7);
  const asked = one(sp.month);
  const month = MONTH.test(asked) && asked <= thisMonth ? asked : thisMonth;

  const [register, stops] = await Promise.all([
    can(actor, "register.read")
      ? listElevatorTable(db, actor, { agreement: "maintenance", status: "active" })
      : Promise.resolve({ rows: [], truncated: false }),
    listIdlePeriodsInMonth(db, actor, { month }),
  ]);
  const elevators: BoardElevator[] = register.rows.map((e) => ({
    id: e.id,
    code: e.internalCode,
    entrance: e.entrance,
    buildingId: e.buildingId,
    address: e.addressLine,
    locality: e.locality,
    clientId: e.clientId,
    clientName: e.clientName,
  }));
  const bm = boardMonth(month, today);
  const ui = locale as UiLocale;
  const months: { value: string; label: string }[] = [];
  for (let m = thisMonth, i = 0; i < MONTHS_BACK; i++, m = previousMonth(m)) {
    months.push({ value: m, label: formatMonth(m, ui) });
  }
  if (!months.some((m) => m.value === month))
    months.push({ value: month, label: formatMonth(month, ui) });

  return (
    <ElevatorBoardScreen
      key={month}
      rows={boardRows(elevators, stops, bm)}
      view={{
        month,
        label: formatMonth(month, ui),
        daysInMonth: bm.daysInMonth,
        lastDay: bm.lastDay,
      }}
      months={months}
      initial={readQuery(sp)}
      today={today}
      canWrite={can(actor, "servicing.idle.write")}
      canConfirm={can(actor, "servicing.idle.confirm")}
      truncatedAt={register.truncated ? REGISTER_TABLE_CAP : null}
      actions={{
        record: reportStoppedAction,
        end: backInServiceAction,
        confirm: confirmIdleAction,
        reject: rejectIdleAction,
        setBilling: setIdleBillingAction,
      }}
    />
  );
}
