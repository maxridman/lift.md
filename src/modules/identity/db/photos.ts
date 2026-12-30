import { and, eq } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { user, userPhoto } from "./schema";

/** Profile photos (ADR-120): the picture here, its address in user.image. */
export async function upsertUserPhoto(
  tx: DbExecutor,
  row: { userId: string; jpeg: Buffer; updatedBy: string; updatedAt: Date },
): Promise<void> {
  const { jpeg, updatedBy, updatedAt } = row;
  await tx
    .insert(userPhoto)
    .values(row)
    .onConflictDoUpdate({ target: userPhoto.userId, set: { jpeg, updatedBy, updatedAt } });
}

export async function deleteUserPhoto(tx: DbExecutor, userId: string): Promise<boolean> {
  const rows = await tx
    .delete(userPhoto)
    .where(eq(userPhoto.userId, userId))
    .returning({ userId: userPhoto.userId });
  return rows.length > 0;
}

/** The JPEG of a staff user, leavers included (their name still shows in histories). */
export async function selectUserPhoto(db: DbExecutor, userId: string): Promise<Buffer | null> {
  const [row] = await db
    .select({ jpeg: userPhoto.jpeg })
    .from(userPhoto)
    .innerJoin(user, eq(user.id, userPhoto.userId))
    .where(and(eq(userPhoto.userId, userId), eq(user.isServiceAccount, false)));
  return row?.jpeg ?? null;
}

export async function selectUserImage(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db.select({ image: user.image }).from(user).where(eq(user.id, userId));
  return row?.image ?? null;
}
