/**
 * The demo month (M2 phase 12): after the register is loaded, `db:seed`
 * gives last month some confirmed stops and approved spare parts and
 * generates its statements, so the billing screens have something to show.
 * Runs once: a month that already has statements is left alone. Everything
 * goes through the real services (authorized, validated, audited).
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { periodLock } from "../../src/composition";
import {
  generatePeriod,
  getPeriodChecklist,
  listActs,
  saveActEdits,
  sendActEdits,
} from "../../src/modules/billing";
import { listElevators } from "../../src/modules/register";
import {
  approveSparePart,
  confirmIdlePeriod,
  IDLE_REASONS,
  recordIdlePeriod,
  recordSparePart,
} from "../../src/modules/servicing";
import type { ActorContext } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { addDays, lastDayOfMonth, previousMonth, todayInChisinau } from "../../src/platform/dates";

const PARTS = [
  { partName: "Door contact", unit: "buc", quantity: "2", unitPriceBani: 45_000 },
  { partName: "Roller guide shoe", unit: "buc", quantity: "4", unitPriceBani: 32_000 },
  { partName: "Cabin light", unit: "buc", quantity: "1", unitPriceBani: 18_500 },
  { partName: "Hydraulic oil", unit: "l", quantity: "12.5", unitPriceBani: 9_000 },
] as const;

export interface DemoMonthResult {
  month: string;
  skipped: boolean;
  stops: number;
  parts: number;
  statements: number;
}

export async function seedDemoMonth(
  db: NodePgDatabase,
  actor: ActorContext,
  now: Date = new Date(),
): Promise<DemoMonthResult> {
  const month = previousMonth(todayInChisinau(now).slice(0, 7));
  const checklist = await getPeriodChecklist(db, actor, { month });
  if (checklist.statements.statements > 0 || checklist.status === "closed") {
    return { month, skipped: true, stops: 0, parts: 0, statements: 0 };
  }
  const deps = { periodLock, now: () => now };
  const { items } = await listElevators(
    db,
    actor,
    { limit: 200, status: "active" },
    { now: () => now },
  );
  const first = `${month}-01`;
  const last = lastDayOfMonth(month);
  let stops = 0;
  let parts = 0;
  for (const [i, elevator] of items.entries()) {
    if (i % 9 === 4) {
      // A stop of 3 to 12 days inside the month; one in four still open at month end.
      const from = addDays(first, (i * 7) % 18);
      const until = addDays(from, 3 + (i % 10));
      const { id } = await recordIdlePeriod(
        db,
        actor,
        {
          elevatorId: elevator.id,
          from,
          until: i % 4 === 0 || until > last ? null : until,
          reason: IDLE_REASONS[i % IDLE_REASONS.length]!,
          affectsFee: true,
        },
        deps,
      );
      await confirmIdlePeriod(db, actor, { idlePeriodId: id }, deps);
      stops++;
    }
    if (i % 13 === 6) {
      const part = PARTS[i % PARTS.length]!;
      const { id } = await recordSparePart(
        db,
        actor,
        {
          elevatorId: elevator.id,
          installedOn: addDays(first, 10 + (i % 15)),
          partName: part.partName,
          quantity: part.quantity,
          unit: part.unit,
          unitPriceBani: part.unitPriceBani,
          billable: true,
        },
        deps,
      );
      // Last month's parts were fitted from stock: no purchase requests.
      await approveSparePart(db, actor, { sparePartId: id, orderThroughProcurement: false }, deps);
      parts++;
    }
  }
  const result = await generatePeriod(db, actor, { month }, { now: () => now });
  await seedActEdits(db, actor, month, () => now);
  return { month, skipped: false, stops, parts, statements: result.created };
}

/** Edits of a few drafts (ADR-114): four wait for approval, two are still being typed. */
async function seedActEdits(
  db: NodePgDatabase,
  actor: ActorContext,
  month: string,
  now: () => Date,
): Promise<void> {
  const acts = (await listActs(db, actor, { month }))
    .filter((a) => a.act && a.act.units.length > 0 && a.act.stops.length === 0)
    .slice(0, 6);
  const sets: { setId: string; version: number }[] = [];
  for (const [i, { statementId, act }] of acts.entries()) {
    const unit = act!.units[0]!;
    const fee = {
      id: newId(),
      kind: "fee" as const,
      contractUnitId: unit.contractUnitId,
      scope: "onward" as const,
      amountBani: String(BigInt(unit.feeBani) + 5_000n * BigInt(i + 1)),
    };
    const stop = {
      id: newId(),
      kind: "stop_add" as const,
      elevatorId: unit.elevatorId,
      from: `${month}-12`,
      lastDay: `${month}-16`,
      reason: "breakdown" as const,
    };
    const { set } = await saveActEdits(
      db,
      actor,
      {
        statementId,
        setId: null,
        version: 0,
        comment: i % 2 === 0 ? "Price from the new annex" : null,
        edits: i % 2 === 0 ? [fee, stop] : [fee],
      },
      { now },
    );
    if (set) sets.push({ setId: set.id, version: set.version });
  }
  await sendActEdits(db, actor, { month, sets: sets.slice(0, 4) }, { now });
}
