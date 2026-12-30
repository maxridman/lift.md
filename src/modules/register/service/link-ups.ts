import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { selectElevator, selectUpsElevators, updateElevatorRow } from "../db/register";
import { setElevatorLinkUpsSchema } from "../schemas";
import { actingUserId, type Deps, nowOf } from "./common";

const LINK_UPS = "register.elevator.link_ups" satisfies PermissionCode;
const READ = "register.read" satisfies PermissionCode;

const STATE = { yes: true, no: false, unknown: null } as const;

/**
 * An elevator's emergency link to the dispatcher and its UPS (Max,
 * 2026-12-30, ADR-118), usually filled in by the technician on site.
 */
export async function setElevatorLinkUps(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setElevatorLinkUpsSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, LINK_UPS);
  const data = setElevatorLinkUpsSchema.parse(input);
  const by = actingUserId(ctx, LINK_UPS);
  const now = nowOf(deps);
  await db.transaction(async (tx) => {
    const row = await selectElevator(tx, data.elevatorId, true);
    if (!row || row.archivedAt) throw new NotFound();
    const before = {
      dispatcherLink: row.dispatcherLink,
      dispatcherLinkType: row.dispatcherLinkType,
      ups: row.ups,
    };
    const dispatcherLink = STATE[data.dispatcherLink];
    const after = {
      dispatcherLink,
      dispatcherLinkType:
        dispatcherLink && data.dispatcherLinkType !== "unknown" ? data.dispatcherLinkType : null,
      ups: STATE[data.ups],
    };
    if (
      before.dispatcherLink === after.dispatcherLink &&
      before.dispatcherLinkType === after.dispatcherLinkType &&
      before.ups === after.ups
    ) {
      return;
    }
    await updateElevatorRow(tx, row.id, {
      ...after,
      // Kept while the UPS stays: the first full discharge is counted from it.
      upsSince: after.ups ? (row.upsSince ?? todayInChisinau(now)) : null,
      updatedAt: now,
      updatedBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.elevator.update",
      entityType: "elevator",
      entityId: row.id,
      before,
      after,
    });
  });
}

export interface UpsElevator {
  id: string;
  /** The day the UPS was marked. */
  upsSince: string;
}

/** Lifts in use with a UPS (servicing works out their discharge dates), or the one named. */
export async function listUpsElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: { elevatorId?: string } = {},
): Promise<UpsElevator[]> {
  authorize(ctx, READ);
  return selectUpsElevators(db, z.uuid().optional().parse(input.elevatorId));
}
