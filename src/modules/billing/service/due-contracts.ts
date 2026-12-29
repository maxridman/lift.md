import { type CoveredContract, listCoveredContracts } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { closesQuarter, quarterMonths } from "../periods";

export interface DueContracts {
  /** Get a statement with this month: monthly ones, and in a quarter's last month its quarterly ones. */
  due: CoveredContract[];
  /** Billed by quarter: their statement comes with the quarter's last month (ADR-113). */
  later: CoveredContract[];
}

/**
 * Which contracts a month bills, without fees, for the checklist and closing
 * (`billing.read`, checked by the register). The same rule as computeMonth: a
 * quarterly contract that ended in January is due in March.
 */
export async function listDueContracts(
  db: DbExecutor,
  ctx: ActorContext,
  month: string,
): Promise<DueContracts> {
  const covered = await listCoveredContracts(db, ctx, { month });
  if (!closesQuarter(month)) {
    return {
      due: covered.filter((c) => !c.quarterly),
      later: covered.filter((c) => c.quarterly),
    };
  }
  const due = new Map(covered.map((c) => [c.id, c]));
  const known = (c: CoveredContract, id: string) => c.buildings.some((b) => b.id === id);
  for (const earlier of quarterMonths(month).slice(0, 2)) {
    for (const c of await listCoveredContracts(db, ctx, { month: earlier })) {
      if (!c.quarterly) continue;
      // An address left in January still has its act in March.
      const last = due.get(c.id) ?? { ...c, buildings: [] };
      const gone = c.buildings.filter((b) => !known(last, b.id));
      due.set(c.id, { ...last, buildings: [...last.buildings, ...gone] });
    }
  }
  return { due: [...due.values()], later: [] };
}
