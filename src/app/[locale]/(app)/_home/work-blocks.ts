import { getCloseBlockers, listPeriods, type PeriodSummary } from "@/modules/billing";
import type { ClosingMonth, ClosingStep } from "@/modules/billing/ui/closing-card";
import { describeElevators } from "@/modules/register";
import { covers, getRosterWeek, type RosterWeek, type Team } from "@/modules/roster";
import type { RosterPersonToday } from "@/modules/roster/ui/today-roster-card";
import { getMonthOpenItems, listOngoingIdlePeriods } from "@/modules/servicing";
import type { StoppedNow } from "@/modules/servicing/ui/stopped-now-card";
import { type ActorContext, can } from "@/platform/actor";
import type { IsoDate } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";

/** The start page's blocks for accounting, servicing and the rosters (ADR-117). */

const STOPS_SHOWN = 5;
const DAY_MS = 86_400_000;

/** The oldest generated month that is not closed yet: its work comes first. */
export async function loadOpenPeriod(db: Db, actor: ActorContext): Promise<PeriodSummary | null> {
  const periods = await listPeriods(db, actor);
  return periods.findLast((p) => p.status === "open" || p.status === "review") ?? null;
}

/** How far the month is and what is left before it can close. */
export async function loadClosing(
  db: Db,
  actor: ActorContext,
  period: PeriodSummary,
  bankToReview: number | undefined,
): Promise<ClosingMonth> {
  const { month } = period;
  const [blockers, servicing] = await Promise.all([
    getCloseBlockers(db, actor, { month }),
    getMonthOpenItems(db, actor, { month }),
  ]);
  const page = `/billing/periods/${month}`;
  const inServicing = (href: string) => (can(actor, "servicing.read") ? href : null);
  const steps: [ClosingStep, number, string | null][] = [
    ["stopsToConfirm", servicing.reportedIdle, inServicing("/servicing/idle-periods")],
    ["partsToApprove", servicing.requestedParts, inServicing("/servicing/parts")],
    ["partsToPrice", servicing.unpricedParts, inServicing("/servicing/parts")],
    ["drafts", blockers.drafts, page],
    ["notBilled", blockers.notBilled.length, page],
    ["undecided", blockers.undecided.length, page],
    ["flagged", blockers.flagged, `${page}?f.show=flagged`],
    [
      "openEdits",
      blockers.openEdits,
      can(actor, "billing.act_edit.write") ? `/billing/acts?month=${month}` : null,
    ],
    ["notSent", blockers.notSent, page],
    ["draftInvoices", blockers.draftInvoices, page],
    ["invoicesNotSent", blockers.invoicesNotSent, page],
    ["bankToReview", bankToReview ?? 0, "/bank/transactions?tab=review"],
  ];
  return {
    month,
    statements: period.statements,
    approved: Math.min(period.live, period.statements),
    sent: Math.min(period.sent, period.statements),
    left: steps.flatMap(([step, n, href]) => (n > 0 ? [{ step, n, href }] : [])),
  };
}

export async function loadStopped(
  db: Db,
  actor: ActorContext,
  today: IsoDate,
): Promise<{ stops: StoppedNow[]; total: number }> {
  const all = await listOngoingIdlePeriods(db, actor, { today });
  const shown = all.slice(0, STOPS_SHOWN);
  const lifts =
    shown.length && can(actor, "register.read")
      ? await describeElevators(db, actor, { ids: shown.map((s) => s.elevatorId) })
      : [];
  const byId = new Map(lifts.map((l) => [l.id, l]));
  return {
    total: all.length,
    stops: shown.map((s) => {
      const lift = byId.get(s.elevatorId);
      return {
        id: s.id,
        elevator: lift ? { id: lift.id, code: lift.internalCode, address: lift.address } : null,
        reason: s.reason,
        days: Math.round((Date.parse(today) - Date.parse(s.from)) / DAY_MS) + 1,
      };
    }),
  };
}

export async function loadRosterToday(db: Db, actor: ActorContext, team: Team) {
  return rosterToday(await getRosterWeek(db, actor, { team }));
}

/** Everyone with something planned today: visits done of all, and the next lift or the projects. */
export function rosterToday(
  week: Pick<RosterWeek, "team" | "today" | "people" | "entries">,
): RosterPersonToday[] {
  return week.people.flatMap((person) => {
    const mine = week.entries.filter(
      (e) => e.personId === person.id && e.status !== "cancelled" && covers(e, week.today),
    );
    if (mine.length === 0) return [];
    const name = (e: (typeof mine)[number]) =>
      [e.target.label, e.target.detail].filter(Boolean).join(" · ");
    const next = mine.find((e) => e.status !== "visited");
    return [
      {
        id: person.id,
        name: person.name,
        total: mine.length,
        visited: mine.filter((e) => e.status === "visited").length,
        detail: week.team === "installation" ? mine.map(name).join(", ") : next ? name(next) : null,
      },
    ];
  });
}
