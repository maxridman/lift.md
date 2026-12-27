import type { z } from "zod";

import { listUncoveredElevators } from "@/modules/register";
import { getMonthOpenItems } from "@/modules/servicing";
import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { countMonthStatements, selectPeriod } from "../db/statements";
import { generatePeriodSchema } from "../schemas";
import { listDueContracts } from "./due-contracts";

/**
 * The month's blocking checklist and progress (docs/ARCHITECTURE.md section
 * 5.6, step 1): open servicing work, elevators no contract covers, drafts
 * to regenerate, warnings that block approval, statements whose inputs
 * changed after approval.
 */
export async function getPeriodChecklist(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof generatePeriodSchema>,
) {
  authorize(ctx, "billing.read");
  const { month } = generatePeriodSchema.parse(input);
  const start = `${month}-01`;
  const period = await selectPeriod(db, start);
  const servicing = await getMonthOpenItems(db, ctx, { month });
  const uncovered = await listUncoveredElevators(db, ctx, { month });
  const statements = await countMonthStatements(db, start);
  const { later } = await listDueContracts(db, ctx, month);
  return {
    month,
    status: (period?.status ?? "open") as "open" | "review" | "closed",
    generatedAt: period?.generatedAt ?? null,
    servicing,
    uncoveredElevators: uncovered,
    /** Billed by quarter, with its last month (ADR-113): not missing here. */
    quarterlyLater: later.map((c) => ({ contractId: c.id, number: c.number })),
    statements,
    /** Nothing blocks approval of the drafts. */
    ready:
      servicing.reportedIdle === 0 &&
      servicing.requestedParts === 0 &&
      servicing.unpricedParts === 0 &&
      statements.needsRegeneration === 0 &&
      statements.noVatRule === 0,
  };
}
