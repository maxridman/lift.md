"use client";
/*
 * MOCKUP ONLY (thread "Design the Head of Servicing lift board"). English
 * strings are hardcoded on purpose: this file shows two layout ideas to Max and
 * is not meant to merge. The chosen option is rebuilt properly (i18n, real data).
 */
import { ChevronDown, ChevronRight, Download, Plus, Search, Wrench } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Badge, Button, Card, cn, Drawer, Input, PageHeader, Select, Switch } from "@/ui";

type State = "in_service" | "broken" | "stationary";
type Reason =
  | "breakdown"
  | "awaiting_parts"
  | "client_request"
  | "power_outage"
  | "modernisation"
  | "inspection"
  | "building_works"
  | "client_debt";

interface Period {
  from: number;
  to: number | null;
  reason: Reason;
  excluded: boolean;
  confirmed: boolean;
  note?: string;
  by: string;
}
interface Lift {
  code: string;
  entrance: string;
  periods: Period[];
}
interface Building {
  address: string;
  city: string;
  kind: "Residential" | "Commercial";
  lifts: Lift[];
}
interface Client {
  name: string;
  contract: string;
  buildings: Building[];
}

const TODAY = 14;
const DAYS = 31;

const REASONS: Record<Reason, { label: string; state: Exclude<State, "in_service"> }> = {
  breakdown: { label: "Breakdown", state: "broken" },
  awaiting_parts: { label: "Awaiting parts", state: "broken" },
  client_request: { label: "Client request", state: "stationary" },
  power_outage: { label: "Power outage", state: "stationary" },
  modernisation: { label: "Modernisation", state: "stationary" },
  inspection: { label: "State inspection", state: "stationary" },
  building_works: { label: "Building works", state: "stationary" },
  client_debt: { label: "Suspended, unpaid bills", state: "stationary" },
};

const p = (
  from: number,
  to: number | null,
  reason: Reason,
  excluded: boolean,
  by: string,
  note?: string,
  confirmed = true,
): Period => ({ from, to, reason, excluded, by, note, confirmed });
const L = (code: string, entrance: string, ...periods: Period[]): Lift => ({
  code,
  entrance,
  periods,
});

const CLIENTS: Client[] = [
  {
    name: "Asociația de Proprietari Demo 8",
    contract: "DS-2024/018",
    buildings: [
      {
        address: "str. Dacia 8",
        city: "Orhei",
        kind: "Residential",
        lifts: [
          L(
            "L-000018",
            "Sc. 1",
            p(13, null, "breakdown", true, "V. Rusu", "Contactor burnt out, needs replacing"),
          ),
          L("L-000019", "Sc. 2", p(14, null, "breakdown", true, "V. Rusu", "Contactor burnt out")),
          L("L-000020", "Sc. 3"),
        ],
      },
      {
        address: "str. Dacia 10",
        city: "Orhei",
        kind: "Residential",
        lifts: [
          L("L-000021", "Sc. 1"),
          L("L-000022", "Sc. 2", p(3, 4, "breakdown", true, "I. Ciobanu")),
        ],
      },
    ],
  },
  {
    name: "Asociația de Proprietari Demo 39",
    contract: "DS-2023/039",
    buildings: [
      {
        address: "str. Calea Ieșilor 39/2",
        city: "Bălți",
        kind: "Residential",
        lifts: [
          L("L-000121", "Sc. 1"),
          L(
            "L-000122",
            "Sc. 2",
            p(
              9,
              null,
              "client_request",
              false,
              "A. Popa",
              "Stairwell repairs, residents asked to stop it",
            ),
          ),
          L(
            "L-000123",
            "Sc. 4",
            p(14, null, "breakdown", true, "A. Popa", "Contactor burnt out", false),
          ),
          L("L-000124", "Sc. 5"),
        ],
      },
    ],
  },
  {
    name: "Moldcenter Business SRL",
    contract: "DS-2025/104",
    buildings: [
      {
        address: "bd. Ștefan cel Mare 65",
        city: "Chișinău",
        kind: "Commercial",
        lifts: [
          L("L-000301", "Lift A"),
          L(
            "L-000302",
            "Lift B",
            p(1, 6, "power_outage", false, "Dispatcher"),
            p(10, 11, "awaiting_parts", true, "M. Lungu"),
          ),
          L(
            "L-000303",
            "Service",
            p(2, null, "modernisation", true, "Office", "Cabin replacement"),
          ),
          L("L-000304", "Lift C"),
        ],
      },
      {
        address: "str. Ismail 33",
        city: "Chișinău",
        kind: "Commercial",
        lifts: [L("L-000311", "Lift A"), L("L-000312", "Lift B")],
      },
    ],
  },
  {
    name: "Asociația de Proprietari Demo 112",
    contract: "DS-2022/112",
    buildings: [
      {
        address: "str. Independenței 12",
        city: "Chișinău",
        kind: "Residential",
        lifts: [
          L(
            "L-000410",
            "Sc. 1",
            p(11, null, "client_debt", false, "Office", "Suspended after 3 unpaid months"),
          ),
          L("L-000411", "Sc. 2", p(11, null, "client_debt", false, "Office")),
          L("L-000412", "Sc. 3", p(11, null, "client_debt", false, "Office")),
        ],
      },
    ],
  },
];

const openPeriod = (l: Lift) => l.periods.find((x) => x.to === null);
const stateOf = (l: Lift): State => {
  const o = openPeriod(l);
  return o ? REASONS[o.reason].state : "in_service";
};
const daysOf = (x: Period) => (x.to ?? TODAY) - x.from + 1;
const stoppedDays = (l: Lift) => l.periods.reduce((s, x) => s + daysOf(x), 0);
const excludedDays = (l: Lift) =>
  l.periods.filter((x) => x.excluded && x.confirmed).reduce((s, x) => s + daysOf(x), 0);
const pad = (d: number) => `${String(d).padStart(2, "0")}.12`;

const ALL_LIFTS = CLIENTS.flatMap((c) => c.buildings.flatMap((b) => b.lifts));
const count = (s: State) => ALL_LIFTS.filter((l) => stateOf(l) === s).length;
const COUNTS: Record<string, number> = {
  all: 612,
  in_service: 612 - count("broken") - count("stationary"),
  broken: count("broken"),
  stationary: count("stationary"),
  toConfirm: ALL_LIFTS.flatMap((l) => l.periods).filter((x) => !x.confirmed).length,
};

/* Proposed new token pair `--stationary` (orange); `warning` reads brown in light mode. */
const STATIONARY_CSS = `
:root { --mock-stationary: #d9690b; --mock-stationary-subtle: #fdebd8; }
.dark { --mock-stationary: #ff9f45; --mock-stationary-subtle: #3d2a18; }
`;

const DOT: Record<State, string> = {
  in_service: "bg-success",
  broken: "bg-danger",
  stationary: "bg-[var(--mock-stationary)]",
};

function StateBadge({ lift }: { lift: Lift }) {
  const s = stateOf(lift);
  const o = openPeriod(lift);
  if (s === "in_service")
    return (
      <Badge tone="success" size="md">
        <span className={cn("size-2 rounded-full", DOT[s])} /> In Service
      </Badge>
    );
  return (
    <span className="flex flex-col items-start gap-0.5">
      {s === "broken" ? (
        <Badge tone="danger" size="md">
          <span className={cn("size-2 rounded-full", DOT[s])} /> Out of Service · Broken
        </Badge>
      ) : (
        <Badge
          size="md"
          className="bg-[var(--mock-stationary-subtle)] text-[var(--mock-stationary)]"
        >
          <span className={cn("size-2 rounded-full", DOT[s])} /> Out of Service · Not a breakdown
        </Badge>
      )}
      {o ? (
        <span className="text-secondary text-text-muted">
          {REASONS[o.reason].label} · since {pad(o.from)} · {daysOf(o)} d
          {!o.confirmed ? (
            <span className="ml-1 font-medium text-warning">· to confirm</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

function dayStyle(per: Period) {
  const color = REASONS[per.reason].state === "broken" ? "var(--danger)" : "var(--mock-stationary)";
  return per.excluded
    ? { background: color }
    : {
        background: `repeating-linear-gradient(135deg, ${color} 0 2px, transparent 2px 4px)`,
        boxShadow: `inset 0 0 0 1px ${color}`,
      };
}

/** 31 day cells. Solid = excluded from billing, striped = stopped but still billed. */
function MonthStrip({ lift, large = false }: { lift: Lift; large?: boolean }) {
  return (
    <div className={cn("flex", large ? "gap-1" : "gap-[2px]")} aria-label="December 2026">
      {Array.from({ length: DAYS }, (_, i) => {
        const d = i + 1;
        const per = lift.periods.find((x) => d >= x.from && d <= (x.to ?? TODAY));
        const future = d > TODAY;
        return (
          <span
            key={d}
            title={pad(d)}
            className={cn(
              "rounded-[2px]",
              large ? "h-6 flex-1" : "h-4 w-[5px]",
              !per && (future ? "bg-surface-muted" : "bg-success/30"),
            )}
            style={per ? dayStyle(per) : undefined}
          />
        );
      })}
    </div>
  );
}

function Legend() {
  const sample = (excluded: boolean) =>
    dayStyle({ from: 1, to: 1, reason: "breakdown", excluded, confirmed: true, by: "" });
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-secondary text-text-muted">
      <span className="flex items-center gap-1.5">
        <span className={cn("size-2.5 rounded-full", DOT.in_service)} /> In Service
      </span>
      <span className="flex items-center gap-1.5">
        <span className={cn("size-2.5 rounded-full", DOT.broken)} /> Out of Service: broken
      </span>
      <span className="flex items-center gap-1.5">
        <span className={cn("size-2.5 rounded-full", DOT.stationary)} /> Out of Service: stopped,
        not a breakdown
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-[2px]" style={sample(true)} /> solid day: excluded from
        billing
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-[2px]" style={sample(false)} /> striped day: stopped, still
        billed
      </span>
    </div>
  );
}

const FILTERS: { id: string; label: string; dot?: string }[] = [
  { id: "all", label: "All lifts" },
  { id: "in_service", label: "In Service", dot: DOT.in_service },
  { id: "broken", label: "Broken", dot: DOT.broken },
  { id: "stationary", label: "Stopped, not a breakdown", dot: DOT.stationary },
  { id: "toConfirm", label: "To confirm" },
];

function Toolbar({ phone }: { phone: boolean }) {
  const [filter, setFilter] = useState("all");
  return (
    <div className="flex flex-col gap-3">
      <div className={cn("flex gap-2", phone ? "-mx-1 overflow-x-auto px-1 pb-1" : "flex-wrap")}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={cn(
              "flex h-control-md shrink-0 items-center gap-2 rounded-full border px-4 text-label whitespace-nowrap",
              filter === f.id
                ? "border-primary bg-primary-subtle text-text"
                : "border-border bg-surface text-text-muted hover:bg-surface-hover",
            )}
          >
            {f.dot ? <span className={cn("size-2.5 rounded-full", f.dot)} /> : null}
            {f.label}
            <span className="font-semibold text-text numeric">{COUNTS[f.id]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full md:max-w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-text-subtle" />
          <Input className="pl-9" placeholder="Search client, address or lift code" />
        </div>
        {phone ? null : (
          <>
            <Select
              className="w-56"
              aria-label="Group by"
              defaultValue="client"
              options={[
                { value: "client", label: "Group: Client › Address" },
                { value: "address", label: "Group: Address only" },
              ]}
            />
            <Select
              className="w-40"
              aria-label="City"
              defaultValue="all"
              options={[
                { value: "all", label: "All cities" },
                { value: "chisinau", label: "Chișinău" },
                { value: "balti", label: "Bălți" },
                { value: "orhei", label: "Orhei" },
              ]}
            />
            <Select
              className="w-44"
              aria-label="Month"
              defaultValue="2026-12"
              options={[
                { value: "2026-12", label: "December 2026" },
                { value: "2026-11", label: "November 2026" },
              ]}
            />
          </>
        )}
      </div>
    </div>
  );
}

function CountDots({ lifts }: { lifts: Lift[] }) {
  return (
    <span className="flex items-center gap-3 text-secondary">
      {(["in_service", "broken", "stationary"] as State[]).map((s) => {
        const n = lifts.filter((l) => stateOf(l) === s).length;
        return n ? (
          <span key={s} className="flex items-center gap-1 numeric">
            <span className={cn("size-2 rounded-full", DOT[s])} />
            {n}
          </span>
        ) : null;
      })}
    </span>
  );
}

function PeriodRow({ x }: { x: Period }) {
  const st = REASONS[x.reason].state;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3 first:border-t-0">
      <span className={cn("size-2.5 shrink-0 rounded-full", DOT[st])} />
      <span className="min-w-44 flex-1">
        <span className="block font-medium">
          {REASONS[x.reason].label} · {pad(x.from)} –{" "}
          {x.to ? pad(x.to) : <span className="text-warning">still stopped</span>}
          <span className="ml-1 font-normal text-text-muted numeric">({daysOf(x)} d)</span>
        </span>
        <span className="block text-secondary text-text-muted">
          {x.note ? `${x.note} · ` : ""}reported by {x.by}
          {x.confirmed ? " · confirmed" : ""}
        </span>
      </span>
      {x.confirmed ? (
        <Switch defaultChecked={x.excluded} label="Exclude from billing" />
      ) : (
        <span className="flex gap-1">
          <Button size="sm">Confirm</Button>
          <Button size="sm" variant="ghost">
            Reject
          </Button>
        </span>
      )}
    </div>
  );
}

/* ---------------- Option A: grouped list ---------------- */

function LiftRowA({
  l,
  onOpen,
  expanded,
  phone,
}: {
  l: Lift;
  onOpen: () => void;
  expanded: boolean;
  phone: boolean;
}) {
  const s = stateOf(l);
  const code = (
    <span className="flex items-center gap-2">
      <span className={cn("size-3 shrink-0 rounded-full", DOT[s])} />
      <span className="flex flex-col">
        <span className="font-medium text-primary numeric">{l.code}</span>
        <span className="text-secondary text-text-muted">{l.entrance}</span>
      </span>
    </span>
  );
  const action =
    s === "in_service" ? (
      <Button size="sm" variant="secondary">
        Set Out of Service
      </Button>
    ) : (
      <Button size="sm" variant="secondary">
        Back in Service
      </Button>
    );
  if (phone)
    return (
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-2 border-t border-border px-4 py-3 text-left"
      >
        <span className="flex items-start justify-between gap-2">
          {code}
          <ChevronRight className="mt-1 size-4 text-text-subtle" />
        </span>
        <StateBadge lift={l} />
        <MonthStrip lift={l} />
      </button>
    );
  return (
    <div>
      <div className="grid grid-cols-[9rem_1fr_11rem_7rem_15rem] items-center gap-4 border-t border-border px-4 py-2.5 pl-11 hover:bg-surface-hover">
        {code}
        <StateBadge lift={l} />
        <MonthStrip lift={l} />
        <span className="text-secondary numeric">
          {stoppedDays(l) ? (
            <>
              <span className="block">{stoppedDays(l)} d stopped</span>
              <span className="block text-text-muted">{excludedDays(l)} d excluded</span>
            </>
          ) : (
            <span className="text-text-subtle">–</span>
          )}
        </span>
        <span className="flex items-center justify-end gap-1">
          {action}
          <Button size="sm" variant="ghost" onClick={onOpen}>
            Periods
          </Button>
        </span>
      </div>
      {expanded ? (
        <div className="border-t border-border bg-surface-muted/50 px-4 py-1 pl-16">
          {l.periods.map((x, i) => (
            <PeriodRow key={i} x={x} />
          ))}
          <Button size="sm" variant="ghost" iconLeft={<Plus />} className="my-2">
            Add Stationary Period
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function OptionA({
  onOpen,
  expanded,
  phone,
}: {
  onOpen: (l: Lift) => void;
  expanded: string | null;
  phone: boolean;
}) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  return (
    <div className="flex flex-col gap-4">
      {CLIENTS.map((c) => {
        const isClosed = closed[c.name] ?? false;
        const lifts = c.buildings.flatMap((b) => b.lifts);
        return (
          <Card key={c.name} padding="none" className="overflow-hidden">
            <button
              type="button"
              onClick={() => setClosed({ ...closed, [c.name]: !isClosed })}
              className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 bg-surface-muted px-4 py-3 text-left"
            >
              {isClosed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
              <span className="font-heading font-semibold">{c.name}</span>
              <span className="text-secondary text-text-muted">
                Contract {c.contract} · {lifts.length} lifts
              </span>
              <span className="ml-auto">
                <CountDots lifts={lifts} />
              </span>
            </button>
            {isClosed
              ? null
              : c.buildings.map((b) => (
                  <div key={b.address}>
                    <div
                      className={cn(
                        "flex flex-wrap items-center gap-3 border-t border-border py-2 pr-4",
                        phone ? "pl-4" : "pl-11",
                      )}
                    >
                      <span className="font-medium">
                        {b.address}, {b.city}
                      </span>
                      <Badge tone="neutral">{b.kind}</Badge>
                      <span className="ml-auto">
                        <CountDots lifts={b.lifts} />
                      </span>
                    </div>
                    {b.lifts.map((l) => (
                      <LiftRowA
                        key={l.code}
                        l={l}
                        phone={phone}
                        onOpen={() => onOpen(l)}
                        expanded={expanded === l.code}
                      />
                    ))}
                  </div>
                ))}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- Option B: tile board ---------------- */

function Tile({ lift, onOpen }: { lift: Lift; onOpen: () => void }) {
  const s = stateOf(lift);
  const o = openPeriod(lift);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "relative flex h-16 w-24 flex-col justify-between rounded-md border p-2 text-left transition-colors",
        s === "in_service" &&
          "border-success/40 bg-success-subtle text-success hover:border-success",
        s === "broken" && "border-danger-solid bg-danger-solid text-white",
        s === "stationary" &&
          "border-[var(--mock-stationary)] bg-[var(--mock-stationary)] text-white dark:text-black",
      )}
    >
      <span className="text-secondary font-semibold numeric">
        {lift.code.replace("L-000", "L-")}
      </span>
      <span className="flex items-end justify-between text-secondary">
        <span className="opacity-90">{lift.entrance}</span>
        {o ? <span className="font-semibold numeric">{daysOf(o)} d</span> : null}
      </span>
      {o && !o.confirmed ? (
        <span className="absolute -top-2 -right-2 rounded-full border-2 border-surface bg-primary-solid px-1.5 text-[10px] leading-4 font-bold text-on-primary">
          ?
        </span>
      ) : null}
    </button>
  );
}

function OptionB({ onOpen }: { onOpen: (l: Lift) => void }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {CLIENTS.map((c) => {
        const lifts = c.buildings.flatMap((b) => b.lifts);
        return (
          <Card
            key={c.name}
            title={c.name}
            description={`Contract ${c.contract} · ${lifts.length} lifts`}
            actions={<CountDots lifts={lifts} />}
          >
            <div className="flex flex-col gap-4">
              {c.buildings.map((b) => (
                <div key={b.address} className="flex flex-col gap-2">
                  <span className="flex items-center gap-2 text-label">
                    <span className="font-medium">
                      {b.address}, {b.city}
                    </span>
                    <Badge tone="neutral">{b.kind}</Badge>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {b.lifts.map((l) => (
                      <Tile key={l.code} lift={l} onOpen={() => onOpen(l)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- Lift drawer (shared) ---------------- */

function LiftDrawer({
  lift,
  onClose,
  phone,
}: {
  lift: Lift | null;
  onClose: () => void;
  phone: boolean;
}) {
  if (!lift) return null;
  const s = stateOf(lift);
  const client = CLIENTS.find((c) => c.buildings.some((b) => b.lifts.includes(lift)))!;
  const building = client.buildings.find((b) => b.lifts.includes(lift))!;
  return (
    <Drawer
      open
      side={phone ? "bottom" : "right"}
      onOpenChange={(o) => (o ? null : onClose())}
      title={`${lift.code} · ${lift.entrance}`}
      description={`${building.address}, ${building.city} · ${client.name}`}
      footer={
        <span className="flex w-full justify-between gap-2">
          <Button variant="secondary" iconLeft={<Plus />}>
            Add Period
          </Button>
          {s === "in_service" ? (
            <Button variant="danger">Set Out of Service</Button>
          ) : (
            <Button>Back in Service</Button>
          )}
        </span>
      }
    >
      <div className="flex flex-col gap-5">
        <StateBadge lift={lift} />
        <div className="flex flex-col gap-2">
          <span className="flex justify-between text-label">
            <span className="font-medium">December 2026</span>
            <span className="text-text-muted numeric">
              {stoppedDays(lift)} d stopped · {excludedDays(lift)} d excluded
            </span>
          </span>
          <MonthStrip lift={lift} large />
          <span className="flex justify-between text-secondary text-text-subtle numeric">
            <span>01</span>
            <span>15</span>
            <span>31</span>
          </span>
        </div>
        <div>
          <span className="mb-1 block font-medium">Stationary periods</span>
          {lift.periods.length ? (
            lift.periods.map((x, i) => <PeriodRow key={i} x={x} />)
          ) : (
            <span className="text-text-muted">No stops this month.</span>
          )}
        </div>
        {phone ? null : (
          <div className="rounded-md border border-dashed border-border-strong p-3 text-secondary text-text-muted">
            <span className="mb-1 flex items-center gap-1.5 font-medium text-text">
              <Wrench className="size-4" /> Set Out of Service asks for
            </span>
            From date · Reason · Note · Exclude from billing. Breakdown and Awaiting parts show red;
            Client request, Power outage, Modernisation, State inspection, Building works and Unpaid
            bills show orange.
          </div>
        )}
      </div>
    </Drawer>
  );
}

export function LiftBoardScreen() {
  const params = useSearchParams();
  const variant = params.get("v") === "b" ? "b" : "a";
  const phone = params.get("phone") === "1";
  const initial = params.get("open");
  const [drawer, setDrawer] = useState<Lift | null>(
    initial ? (ALL_LIFTS.find((l) => l.code === initial) ?? null) : null,
  );
  const expanded = params.get("expand");

  return (
    <>
      <style>{STATIONARY_CSS}</style>
      <PageHeader
        title="Lift Board"
        description="Every lift under a maintenance contract, grouped by client and address."
        breadcrumbs={[{ label: "Servicing" }, { label: "Lift Board" }]}
        actions={
          phone ? null : (
            <Button variant="secondary" iconLeft={<Download />}>
              Export
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <Toolbar phone={phone} />
        {phone ? null : <Legend />}
        {variant === "a" ? (
          <OptionA onOpen={setDrawer} expanded={expanded} phone={phone} />
        ) : (
          <OptionB onOpen={setDrawer} />
        )}
      </div>
      <LiftDrawer lift={drawer} phone={phone} onClose={() => setDrawer(null)} />
    </>
  );
}
