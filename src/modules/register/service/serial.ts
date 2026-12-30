import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import { selectElevator, updateElevatorRow } from "../db/register";
import { addElevatorSerialSchema } from "../schemas";
import { actingUserId, type Deps, nowOf } from "./common";

const SERIAL = "register.elevator.serial" satisfies PermissionCode;

/**
 * Fills in an elevator's missing serial number, usually by the technician on
 * the first visit (Max, 2026-12-30). It only adds: a number that is already
 * there is corrected in the elevator's form (`register.elevator.write`).
 */
export async function addElevatorSerial(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addElevatorSerialSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SERIAL);
  const { elevatorId, serialNo } = addElevatorSerialSchema.parse(input);
  const by = actingUserId(ctx, SERIAL);
  await db.transaction(async (tx) => {
    const before = await selectElevator(tx, elevatorId, true);
    if (!before || before.archivedAt) throw new NotFound();
    if (before.serialNo) throw new Conflict("serial_already_set");
    await updateElevatorRow(tx, elevatorId, { serialNo, updatedAt: nowOf(deps), updatedBy: by });
    await recordAudit(tx, ctx, {
      action: "register.elevator.update",
      entityType: "elevator",
      entityId: elevatorId,
      before: { serialNo: before.serialNo },
      after: { serialNo },
    });
  });
}
