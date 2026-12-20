"use client";

import {
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List,
  PlayCircle,
  Power,
  Search,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import { addDays } from "@/platform/dates";
import {
  Alert,
  Button,
  Card,
  cn,
  EmptyState,
  Input,
  MonthStrip,
  PageHeader,
  SchemaFormDrawer,
  Select,
  StatusBadge,
  StatusTile,
} from "@/ui";

import {
  type BoardFilterState,
  type BoardGroup,
  type BoardRow,
  type BoardState,
  filterBoard,
  groupBoard,
} from "../board";
import { endIdlePeriodSchema, IDLE_REASONS, recordIdlePeriodSchema } from "../schemas";
import { useStripPeriods } from "./strip-periods";
import {
  type BoardFormKind,
  type BoardMonthView,
  ElevatorBoardDrawer,
} from "./elevator-board-drawer";
import type { Action } from "./queue-screens";

export interface ElevatorBoardQuery {
  view: "list" | "board";
  state: BoardFilterState | null;
  q: string;
  group: "client" | "address";
  city: string | null;
}

const DOT: Record<BoardState, string> = {
  in_service: "bg-success",
  out_broken: "bg-danger-solid",
  out_other: "bg-stationary-solid",
};

function CountDots({ rows }: { rows: readonly BoardRow[] }) {
  const t = useTranslations("status.elevatorService");
  return (
    <span className="flex items-center gap-3 text-secondary">
      {(Object.keys(DOT) as BoardState[]).map((s) => {
        const n = rows.filter((r) => r.state === s).length;
        return n ? (
          <span key={s} className="flex items-center gap-1 numeric" title={t(s)}>
            <span aria-hidden="true" className={cn("size-2 rounded-full", DOT[s])} />
            <span className="sr-only">{t(s)}:</span>
            {n}
          </span>
        ) : null;
      })}
    </span>
  );
}

function Legend() {
  const t = useTranslations("servicing.board");
  const item = (cls: string, text: string) => (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("shrink-0", cls)} />
      {text}
    </span>
  );
  const group = (title: string, items: ReactNode) => (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span className="font-medium text-text">{title}</span>
      {items}
    </div>
  );
  // The elevator's state now (dots) and the month's days (bars, as on the strip) are read apart.
  return (
    <div className="flex flex-col gap-2 text-secondary text-text-muted">
      {group(
        t("legendNowTitle"),
        <>
          {item("size-3 rounded-full bg-success", t("legendInService"))}
          {item("size-3 rounded-full bg-danger-solid", t("legendBroken"))}
          {item("size-3 rounded-full bg-stationary-solid", t("legendOther"))}
        </>,
      )}
      {group(
        t("legendDaysTitle"),
        <>
          {item("h-4 w-1.5 bg-success-subtle ring-1 ring-success/30 ring-inset", t("legendWorked"))}
          {item("h-4 w-1.5 bg-danger-solid", t("legendExcluded"))}
          {item("h-4 w-1.5 bg-stop-billed ring-1 ring-warning ring-inset", t("legendBilled"))}
          {item("h-4 w-1.5 bg-surface-muted ring-1 ring-border ring-inset", t("legendFuture"))}
        </>,
      )}
    </div>
  );
}

function StateLine({ row }: { row: BoardRow }) {
  const t = useTranslations("servicing");
  const c = row.current;
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <StatusBadge domain="elevatorService" status={row.state} />
      {c ? (
        <span className="text-secondary text-text-muted">
          {t.has(`idleReasons.${c.reason}`) ? t(`idleReasons.${c.reason}` as never) : c.reason}
          {c.status === "reported" ? (
            <span className="ms-1 font-medium text-warning">· {t("board.toConfirm")}</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

function ListRow({
  row,
  view,
  canWrite,
  onOpen,
  onForm,
}: {
  row: BoardRow;
  view: BoardMonthView;
  canWrite: boolean;
  onOpen: () => void;
  onForm: (kind: BoardFormKind) => void;
}) {
  const t = useTranslations("servicing.board");
  const stripPeriods = useStripPeriods();
  const strip = (
    <MonthStrip
      daysInMonth={view.daysInMonth}
      lastDay={view.lastDay}
      periods={stripPeriods(row)}
      label={t("stripLabel", {
        month: view.label,
        stopped: row.stoppedDays,
        excluded: row.excludedDays,
      })}
    />
  );
  return (
    <li
      data-elevator={row.code}
      className="grid grid-cols-main-aside items-center gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 hover:bg-surface-hover md:ps-11 lg:grid-cols-board-row"
    >
      <button type="button" onClick={onOpen} className="flex items-center gap-2 text-start">
        <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", DOT[row.state])} />
        <span className="flex flex-col">
          <span className="font-medium text-primary numeric hover:underline">{row.code}</span>
          {row.entrance ? (
            <span className="text-secondary text-text-muted">{row.entrance}</span>
          ) : null}
        </span>
      </button>
      <span className="col-span-2 row-start-2 lg:col-span-1 lg:row-start-auto">
        <StateLine row={row} />
      </span>
      <span className="col-span-2 lg:col-span-1">{strip}</span>
      <span className="hidden text-secondary numeric lg:block">
        {row.stoppedDays ? (
          <>
            <span className="block">{t("stoppedDays", { n: row.stoppedDays })}</span>
            <span className="block text-text-muted">
              {t("excludedDays", { n: row.excludedDays })}
            </span>
          </>
        ) : (
          <span className="text-text-subtle">–</span>
        )}
      </span>
      <span className="col-start-2 row-start-1 flex items-center justify-end gap-1 lg:col-start-auto lg:row-start-auto">
        {canWrite ? (
          row.current ? (
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<PlayCircle />}
              onClick={() => onForm("back")}
              className="w-44 justify-center"
            >
              {t("backIn")}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<Power />}
              onClick={() => onForm("out")}
              className="w-44 justify-center"
            >
              {t("setOut")}
            </Button>
          )
        ) : null}
        <Button size="sm" variant="ghost" onClick={onOpen} className="max-md:hidden">
          {t("stops")}
        </Button>
      </span>
    </li>
  );
}

function GroupCard({
  group,
  children,
}: {
  group: BoardGroup;
  children: (rows: BoardRow[], b: BoardGroup["buildings"][number]) => ReactNode;
}) {
  const t = useTranslations("servicing.board");
  const [open, setOpen] = useState(true);
  const rows = group.buildings.flatMap((b) => b.rows);
  return (
    <Card padding="none" className="overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 bg-surface-muted px-4 py-3 text-start"
      >
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="font-semibold">{group.title}</span>
        <span className="text-secondary text-text-muted">
          {group.subtitle ? `${group.subtitle} · ` : ""}
          {t("elevators", { n: rows.length })}
        </span>
        <span className="ms-auto">
          <CountDots rows={rows} />
        </span>
      </button>
      {open
        ? group.buildings.map((b) => (
            <div key={b.id}>
              {group.buildings.length > 1 || group.subtitle === null ? (
                <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2 md:ps-11">
                  <span className="font-medium">
                    {b.address}, {b.locality}
                  </span>
                  <span className="ms-auto">
                    <CountDots rows={b.rows} />
                  </span>
                </div>
              ) : null}
              {children(b.rows, b)}
            </div>
          ))
        : null}
    </Card>
  );
}

const FILTERS: { id: BoardFilterState | null; key: string; dot?: string }[] = [
  { id: null, key: "filterAll" },
  { id: "in_service", key: "filterInService", dot: DOT.in_service },
  { id: "out_broken", key: "filterBroken", dot: DOT.out_broken },
  { id: "out_other", key: "filterOther", dot: DOT.out_other },
  { id: "to_confirm", key: "filterToConfirm" },
];

function Toolbar({
  rows,
  query,
  set,
  months,
  month,
  localities,
}: {
  rows: readonly BoardRow[];
  query: ElevatorBoardQuery;
  set: (patch: Partial<ElevatorBoardQuery & { month: string }>) => void;
  months: { value: string; label: string }[];
  month: string;
  localities: string[];
}) {
  const t = useTranslations("servicing.board");
  const count = (id: BoardFilterState | null) => filterBoard(rows, { state: id }).length;
  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={t("filters")}
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap"
      >
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={query.state === f.id}
            onClick={() => set({ state: f.id })}
            className={cn(
              "flex h-control-md shrink-0 items-center gap-2 rounded-full border px-4 text-label whitespace-nowrap",
              query.state === f.id
                ? "border-primary bg-primary-subtle text-text"
                : "border-border bg-surface text-text-muted hover:bg-surface-hover",
            )}
          >
            {f.dot ? (
              <span aria-hidden="true" className={cn("size-2.5 rounded-full", f.dot)} />
            ) : null}
            {t(f.key as never)}
            <span className="font-semibold text-text numeric">{count(f.id)}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full md:max-w-80">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute start-3 top-1/2 z-10 size-4 -translate-y-1/2 text-text-subtle"
          />
          <Input
            type="search"
            className="ps-9"
            aria-label={t("search")}
            placeholder={t("search")}
            defaultValue={query.q}
            onChange={(e) => set({ q: e.target.value })}
          />
        </div>
        <Select
          className="w-full sm:w-52"
          aria-label={t("groupBy")}
          value={query.group}
          onChange={(v) => set({ group: v === "address" ? "address" : "client" })}
          options={[
            { value: "client", label: t("groupClient") },
            { value: "address", label: t("groupAddress") },
          ]}
        />
        <Select
          className="w-full sm:w-48"
          aria-label={t("city")}
          value={query.city ?? "all"}
          onChange={(v) => set({ city: v && v !== "all" ? v : null })}
          options={[
            { value: "all", label: t("allCities") },
            ...localities.map((l) => ({ value: l, label: l })),
          ]}
        />
        <Select
          className="w-full sm:w-44"
          aria-label={t("month")}
          value={month}
          onChange={(v) => v && set({ month: v })}
          options={months}
        />
      </div>
    </div>
  );
}

function ViewSwitch({
  view,
  onChange,
}: {
  view: "list" | "board";
  onChange: (v: "list" | "board") => void;
}) {
  const t = useTranslations("servicing.board");
  const item = (v: "list" | "board", icon: ReactNode, label: string) => (
    <Button
      size="sm"
      variant={view === v ? "primary" : "secondary"}
      iconLeft={icon}
      aria-pressed={view === v}
      onClick={() => onChange(v)}
    >
      {label}
    </Button>
  );
  return (
    <span role="group" aria-label={t("views")} className="flex gap-1">
      {item("list", <List />, t("viewList"))}
      {item("board", <LayoutGrid />, t("viewBoard"))}
    </span>
  );
}

function BoardTiles({ rows, onOpen }: { rows: BoardRow[]; onOpen: (r: BoardRow) => void }) {
  const t = useTranslations("servicing.board");
  const ts = useTranslations("status.elevatorService");
  return (
    <ul className="flex flex-wrap gap-2 border-t border-border px-4 py-3 md:ps-11">
      {rows.map((r) => {
        const days = r.current ? r.periods.find((p) => p.stopId === r.current?.id) : undefined;
        const n = days ? days.toDay - days.fromDay + 1 : 0;
        const state = ts(r.state);
        return (
          <li key={r.id}>
            <StatusTile
              state={r.state}
              title={r.code}
              subtitle={r.entrance ?? undefined}
              aside={r.current ? t("tileDays", { n }) : undefined}
              marker={
                r.unconfirmed ? (
                  <span className="flex size-5 items-center justify-center rounded-full border-2 border-surface bg-primary-solid text-secondary font-bold text-on-primary">
                    ?
                  </span>
                ) : undefined
              }
              label={`${state}${r.unconfirmed ? `, ${t("toConfirm")}` : ""}`}
              onClick={() => onOpen(r)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Servicing > Elevator Board (ADR-077): every elevator under a maintenance
 * contract, grouped Client > Address, In Service (green), Out of Service
 * broken (red) or for no power or another problem (orange), with the month's
 * stops. List by default, a tile board as the other view (Max, 2026-12-14).
 */
export function ElevatorBoardScreen({
  rows,
  view,
  months,
  initial,
  today,
  canWrite,
  canConfirm,
  truncatedAt,
  actions,
}: {
  rows: BoardRow[];
  view: BoardMonthView;
  months: { value: string; label: string }[];
  initial: ElevatorBoardQuery;
  /** Today in Chisinau: the default day in the forms. */
  today: string;
  canWrite: boolean;
  canConfirm: boolean;
  /** Set when the register returned only the first N elevators. */
  truncatedAt: number | null;
  actions: { record: Action; end: Action; confirm: Action; reject: Action; setBilling: Action };
}) {
  const t = useTranslations("servicing");
  const router = useRouter();
  const [query, setQuery] = useState(initial);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ kind: BoardFormKind; row: BoardRow } | null>(null);
  const localities = useMemo(
    () => [...new Set(rows.map((r) => r.locality))].sort((a, b) => a.localeCompare(b, "ro")),
    [rows],
  );
  const shown = useMemo(
    () =>
      groupBoard(
        filterBoard(rows, { state: query.state, q: query.q, locality: query.city }),
        query.group,
      ),
    [rows, query],
  );
  const open = rows.find((r) => r.id === openId) ?? null;

  const set = (patch: Partial<ElevatorBoardQuery & { month: string }>) => {
    const next = { ...query, ...patch };
    setQuery(next);
    const p = new URLSearchParams();
    if (next.view !== "list") p.set("view", next.view);
    if (next.state) p.set("state", next.state);
    if (next.q) p.set("q", next.q);
    if (next.group !== "client") p.set("group", next.group);
    if (next.city) p.set("city", next.city);
    const month = patch.month ?? view.month;
    p.set("month", month);
    // Filters work on the rows already loaded: only a new month asks the server.
    if (patch.month && patch.month !== view.month) router.push(`/servicing/board?${p.toString()}`);
    else window.history.replaceState(null, "", `?${p.toString()}`);
  };
  const reasons = IDLE_REASONS.map((r) => ({ value: r, label: t(`idleReasons.${r}`) })).sort(
    (a, b) => a.label.localeCompare(b.label),
  );
  const openForm = (kind: BoardFormKind, row: BoardRow) => {
    setOpenId(null);
    setForm({ kind, row });
  };

  return (
    <>
      <PageHeader
        title={t("board.title")}
        description={t("board.description")}
        actions={<ViewSwitch view={query.view} onChange={(v) => set({ view: v })} />}
      />
      <div className="flex flex-col gap-4">
        {canWrite ? null : <Alert tone="info">{t("board.viewOnly")}</Alert>}
        {truncatedAt ? (
          <Alert tone="warning">{t("board.truncated", { n: truncatedAt })}</Alert>
        ) : null}
        <Toolbar
          rows={rows}
          query={query}
          set={set}
          months={months}
          month={view.month}
          localities={localities}
        />
        <Legend />
        {rows.length === 0 ? (
          <EmptyState title={t("board.empty")} description={t("board.emptyHint")} />
        ) : shown.length === 0 ? (
          <EmptyState title={t("board.noMatch")} description={t("board.noMatchHint")} />
        ) : (
          <div className={cn("grid gap-4", query.view === "board" && "xl:grid-cols-2")}>
            {shown.map((g) => (
              <GroupCard key={g.id} group={g}>
                {(list) =>
                  query.view === "board" ? (
                    <BoardTiles rows={list} onOpen={(r) => setOpenId(r.id)} />
                  ) : (
                    <ul>
                      {list.map((r) => (
                        <ListRow
                          key={r.id}
                          row={r}
                          view={view}
                          canWrite={canWrite}
                          onOpen={() => setOpenId(r.id)}
                          onForm={(k) => openForm(k, r)}
                        />
                      ))}
                    </ul>
                  )
                }
              </GroupCard>
            ))}
          </div>
        )}
      </div>

      {open ? (
        <ElevatorBoardDrawer
          row={open}
          view={view}
          canWrite={canWrite}
          canConfirm={canConfirm}
          actions={actions}
          onClose={() => setOpenId(null)}
          onForm={(k) => openForm(k, open)}
        />
      ) : null}
      {form && form.kind !== "back" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setForm(null)}
          formId={`board-${form.kind}`}
          title={`${form.kind === "out" ? t("board.outTitle") : t("board.addTitle")} · ${form.row.code}`}
          intro={t("board.outIntro")}
          schema={recordIdlePeriodSchema}
          defaults={{
            elevatorId: form.row.id,
            from: today,
            until: null,
            reason: "breakdown",
            note: "",
          }}
          fields={[
            { name: "from", label: t("idle.from"), kind: "date", required: true },
            ...(form.kind === "add"
              ? [{ name: "until", label: t("board.until"), kind: "date" as const }]
              : []),
            {
              name: "reason",
              label: t("idle.reason"),
              kind: "select",
              required: true,
              options: reasons,
            },
            { name: "note", label: t("idle.note"), kind: "textarea" },
          ]}
          action={actions.record}
          success={t("idle.saved")}
          idempotent
        />
      ) : null}
      {form?.kind === "back" && form.row.current ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setForm(null)}
          formId="board-back"
          title={`${t("idle.backTitle")} · ${form.row.code}`}
          description={t("queues.backDescription")}
          schema={endIdlePeriodSchema}
          defaults={{
            idlePeriodId: form.row.current.id,
            returnedOn: today > form.row.current.from ? today : addDays(form.row.current.from, 1),
            note: "",
          }}
          fields={[
            { name: "returnedOn", label: t("idle.returnedOn"), kind: "date", required: true },
            { name: "note", label: t("idle.note"), kind: "textarea" },
          ]}
          action={actions.end}
          success={t("idle.backSaved")}
          idempotent
        />
      ) : null}
    </>
  );
}
