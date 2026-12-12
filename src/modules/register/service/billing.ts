import type { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { selectBillableUnits, selectUncoveredElevators } from "../db/register";
import { parseRange, type Range } from "../engine/periods";
import { billableUnitsSchema } from "../schemas";

export interface BillableUnit {
  contractUnitId: string;
  elevatorId: string;
  elevatorCode: string;
  building: { id: string; type: "residential" | "commercial"; address: string };
  coverage: Range;
  /** In force on the month's first day; null when the unit has no fee then. */
  monthlyFeeBani: bigint | null;
  descriptionRo: string;
}

export interface BillableContract {
  id: string;
  clientId: string;
  number: string;
  validity: Range;
  paymentTermsDays: number;
  idleFeePolicy: string;
  idleFeeParams: Record<string, unknown>;
  units: BillableUnit[];
}

function nextMonth(start: string): string {
  const [y, m] = start.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * What billing bills for a month (docs/ARCHITECTURE.md section 5.1): the
 * units of non-draft contracts covered in it, with fees, grouped by
 * contract. It returns fees, so it needs billing's generate permission.
 * Pass the generating transaction for one consistent snapshot.
 */
export async function getBillableUnits(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof billableUnitsSchema>,
): Promise<BillableContract[]> {
  authorize(ctx, "billing.statement.generate");
  const data = billableUnitsSchema.parse(input);
  const start = `${data.month}-01`;
  const rows = await selectBillableUnits(db, start, nextMonth(start), data.contractIds);
  const contracts = new Map<string, BillableContract>();
  for (const row of rows) {
    let found = contracts.get(row.contractId);
    if (!found) {
      found = {
        id: row.contractId,
        clientId: row.clientId,
        number: row.contractNumber,
        validity: parseRange(row.validity),
        paymentTermsDays: row.paymentTermsDays,
        idleFeePolicy: row.idleFeePolicy,
        idleFeeParams: row.idleFeeParams,
        units: [],
      };
      contracts.set(row.contractId, found);
    }
    found.units.push({
      contractUnitId: row.unitId,
      elevatorId: row.elevatorId,
      elevatorCode: row.elevatorCode,
      building: { id: row.buildingId, type: row.buildingType, address: row.address },
      coverage: parseRange(row.coverage),
      monthlyFeeBani: row.monthlyFeeBani,
      descriptionRo: row.descriptionRo,
    });
  }
  return [...contracts.values()];
}

/** Active elevators that no contract covers in the month (the billing checklist, at most 500). */
export async function listUncoveredElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
): Promise<{ id: string; code: string }[]> {
  authorize(ctx, "billing.read");
  const { month } = billableUnitsSchema.pick({ month: true }).parse(input);
  const start = `${month}-01`;
  return selectUncoveredElevators(db, start, nextMonth(start));
}
