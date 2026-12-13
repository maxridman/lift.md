import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { elevatorAssignment } from "./schema";

/** Data access for servicing.elevator_assignment. Services authorize first. */
export async function selectLiveAssignments(
  tx: DbExecutor,
  where: { elevatorId?: string; userId?: string },
): Promise<{ id: string; elevatorId: string; userId: string; assignedAt: Date }[]> {
  return tx
    .select({
      id: elevatorAssignment.id,
      elevatorId: elevatorAssignment.elevatorId,
      userId: elevatorAssignment.userId,
      assignedAt: elevatorAssignment.assignedAt,
    })
    .from(elevatorAssignment)
    .where(
      and(
        isNull(elevatorAssignment.unassignedAt),
        where.elevatorId ? eq(elevatorAssignment.elevatorId, where.elevatorId) : undefined,
        where.userId ? eq(elevatorAssignment.userId, where.userId) : undefined,
      ),
    )
    .orderBy(asc(elevatorAssignment.assignedAt), asc(elevatorAssignment.id));
}

/** Inserts the live assignments that don't exist yet; answers the new rows' elevators. */
export async function insertAssignments(
  tx: DbExecutor,
  rows: { id: string; elevatorId: string; userId: string; assignedBy: string; assignedAt: Date }[],
): Promise<string[]> {
  if (rows.length === 0) return [];
  const inserted = await tx
    .insert(elevatorAssignment)
    .values(rows)
    .onConflictDoNothing()
    .returning({ elevatorId: elevatorAssignment.elevatorId });
  return inserted.map((r) => r.elevatorId);
}

export async function endAssignments(
  tx: DbExecutor,
  where: { userId: string; elevatorIds: readonly string[] },
  by: string,
  at: Date,
): Promise<string[]> {
  if (where.elevatorIds.length === 0) return [];
  const ended = await tx
    .update(elevatorAssignment)
    .set({ unassignedAt: at, unassignedBy: by })
    .where(
      and(
        eq(elevatorAssignment.userId, where.userId),
        inArray(elevatorAssignment.elevatorId, [...where.elevatorIds]),
        isNull(elevatorAssignment.unassignedAt),
      ),
    )
    .returning({ elevatorId: elevatorAssignment.elevatorId });
  return ended.map((r) => r.elevatorId);
}
