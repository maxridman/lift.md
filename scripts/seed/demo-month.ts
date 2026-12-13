/**
 * The demo month (M2 phase 12): after the register is loaded, `db:seed`
 * gives last month some confirmed stops and approved spare parts and
 * generates its statements, so the billing screens have something to show.
 * Runs once: a month that already has statements is left alone. Everything
 * goes through the real services (authorized, validated, audited).
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { periodLock } from "../../src/composition";
import { generatePeriod, getPeriodChecklist } from "../../src/modules/billing";
import { listElevators } from "../../src/modules/register";
import {
  approveSparePart,
  confirmIdlePeriod,
  IDLE_REASONS,
  recordIdlePeriod,
  recordSparePart,
} from "../../src/modules/servicing";
import type { ActorContext } from "../../src/platform/actor";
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
  return { month, skipped: false, stops, parts, statements: result.created };
}
