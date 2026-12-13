import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listStaff } from "@/modules/identity";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { ValidationFailed } from "@/platform/problem";

import { endAssignments, insertAssignments, selectLiveAssignments } from "../db/assignments";
import { actingUserId, mapConflicts, nowOf } from "./common";

/**
 * Technician assignments (M5, ADR-063, OQ-26): which field staff look after
 * which elevators. The Head of Servicing manages them; they drive `/mylifts`,
 * the bot's lift picker and reminders. Only staff who write the service log
 * (technicians, servicing) can be assigned.
 */
const WRITE = "servicing.assignment.write" as const;
const ASSIGNABLE = "servicing.log.write" as const;

const changeSchema = z.strictObject({
  userId: z.uuid(),
  elevatorIds: z.array(z.uuid()).min(1).max(200),
});

export interface Assignee {
  userId: string;
  name: string;
  assignedAt: string;
}

/** Who is assigned to an elevator (servicing.read). */
export async function listElevatorAssignees(
  db: Db,
  ctx: ActorContext,
  input: { elevatorId: string },
): Promise<Assignee[]> {
  authorize(ctx, "servicing.read");
  const elevatorId = z.uuid().parse(input.elevatorId);
  const rows = await selectLiveAssignments(db, { elevatorId });
  if (rows.length === 0) return [];
  const staff = await listStaff(db, ctx, { permission: "servicing.read" });
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return rows
    .filter((r) => names.has(r.userId))
    .map((r) => ({
      userId: r.userId,
      name: names.get(r.userId)!,
      assignedAt: r.assignedAt.toISOString(),
    }));
}

/** Staff who can be assigned (a picker), by name. */
export async function listAssignableStaff(
  db: Db,
  ctx: ActorContext,
): Promise<{ id: string; name: string; roleCode: string }[]> {
  authorize(ctx, WRITE);
  return listStaff(db, ctx, { permission: ASSIGNABLE });
}

/** The elevators assigned to the caller (or the user a worker acts for). */
export async function listMyElevatorIds(db: Db, ctx: ActorContext): Promise<string[]> {
  authorize(ctx, "servicing.read");
  const userId = actingUserId(ctx, "servicing.read");
  return (await selectLiveAssignments(db, { userId })).map((r) => r.elevatorId);
}

/** Refuses anyone who doesn't write the service log (the caller must see field staff too). */
async function assertAssignable(db: Db, ctx: ActorContext, userId: string): Promise<void> {
  const staff = await listStaff(db, ctx, { permission: ASSIGNABLE });
  if (!staff.some((s) => s.id === userId)) {
    throw new ValidationFailed([{ path: "userId", code: "not_assignable" }]);
  }
}

/** Assigns a person to up to 200 elevators; ones already assigned are left as they are. */
export async function assignElevators(
  db: Db,
  ctx: ActorContext,
  input: unknown,
  deps: { now?: () => Date } = {},
): Promise<{ added: number }> {
  authorize(ctx, WRITE);
  const { userId, elevatorIds } = changeSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const now = nowOf(deps);
  await assertAssignable(db, ctx, userId);
  const unique = [...new Set(elevatorIds)];
  return mapConflicts(() =>
    db.transaction(async (tx) => {
      const added = await insertAssignments(
        tx,
        unique.map((elevatorId) => ({
          id: newId(now),
          elevatorId,
          userId,
          assignedBy: by,
          assignedAt: now,
        })),
      );
      for (const elevatorId of added) {
        await recordAudit(tx, ctx, {
          action: "servicing.assignment.add",
          entityType: "elevator",
          entityId: elevatorId,
          after: { userId },
        });
      }
      return { added: added.length };
    }),
  );
}

export async function unassignElevators(
  db: Db,
  ctx: ActorContext,
  input: unknown,
  deps: { now?: () => Date } = {},
): Promise<{ removed: number }> {
  authorize(ctx, WRITE);
  const { userId, elevatorIds } = changeSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const now = nowOf(deps);
  return db.transaction(async (tx) => {
    const ended = await endAssignments(
      tx,
      { userId, elevatorIds: [...new Set(elevatorIds)] },
      by,
      now,
    );
    for (const elevatorId of ended) {
      await recordAudit(tx, ctx, {
        action: "servicing.assignment.remove",
        entityType: "elevator",
        entityId: elevatorId,
        before: { userId },
      });
    }
    return { removed: ended.length };
  });
}
