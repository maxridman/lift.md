import { createHash } from "node:crypto";

import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { NotFound, ValidationFailed } from "@/platform/problem";

import { selectStaffUser, updateUserFields } from "../db/admin";
import { deleteUserPhoto, selectUserImage, selectUserPhoto, upsertUserPhoto } from "../db/photos";
import { cleanPhoto, photoPath } from "../engine/photo";
import { setPhotoSchema, userIdSchema } from "../schemas";

/**
 * Profile photos (Max 2026-12-30, ADR-118): everyone sets their own, and the
 * Global Admin (`identity.role.manage`) sets anyone's. Every signed-in person
 * may see them, like names.
 */
const SELF = "identity.self.manage";
const MANAGE_ROLES = "identity.role.manage";

function authorizeChange(ctx: ActorContext, userId?: string): void {
  authorize(ctx, SELF);
  if (ctx.kind !== "user" || ctx.userId !== userId) authorize(ctx, MANAGE_ROLES);
}

/** Whether the actor may change this user's photo, for screens; the services check again. */
export function canSetPhoto(ctx: ActorContext, userId: string): boolean {
  authorize(ctx, SELF);
  return (ctx.kind === "user" && ctx.userId === userId) || can(ctx, MANAGE_ROLES);
}

export async function setUserPhoto(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setPhotoSchema>,
): Promise<{ image: string }> {
  authorizeChange(ctx, input.userId);
  const data = setPhotoSchema.parse(input);
  const clean = cleanPhoto(Buffer.from(data.jpeg, "base64"));
  if (!clean) throw new ValidationFailed([{ path: "jpeg", code: "photo_not_allowed" }]);
  const jpeg = Buffer.from(clean);
  const version = createHash("sha256").update(jpeg).digest("hex").slice(0, 16);
  const image = photoPath(data.userId, version);
  await db.transaction(async (tx) => {
    const before = await selectStaffUser(tx, data.userId, true);
    if (!before) throw new NotFound();
    await upsertUserPhoto(tx, {
      userId: data.userId,
      jpeg,
      updatedBy: actingUser(ctx),
      updatedAt: new Date(),
    });
    await updateUserFields(tx, data.userId, { image });
    await recordAudit(tx, ctx, {
      action: "identity.user.photo_set",
      entityType: "user",
      entityId: data.userId,
      // The picture itself stays out of the permanent audit log.
      before: { photo: before.image !== null },
      after: { photo: true },
    });
  });
  return { image };
}

export async function removeUserPhoto(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
): Promise<void> {
  authorizeChange(ctx, input.userId);
  const { userId } = userIdSchema.parse(input);
  await db.transaction(async (tx) => {
    if (!(await selectStaffUser(tx, userId, true))) throw new NotFound();
    if (!(await deleteUserPhoto(tx, userId))) return;
    await updateUserFields(tx, userId, { image: null });
    await recordAudit(tx, ctx, {
      action: "identity.user.photo_remove",
      entityType: "user",
      entityId: userId,
      before: { photo: true },
      after: { photo: false },
    });
  });
}

/** The JPEG itself, for any signed-in person. */
export async function readUserPhoto(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
): Promise<Uint8Array> {
  authorize(ctx, SELF);
  const parsed = userIdSchema.safeParse(input);
  const jpeg = parsed.success ? await selectUserPhoto(db, parsed.data.userId) : null;
  if (!jpeg) throw new NotFound();
  return jpeg;
}

/** The signed-in user's own photo address, for the menu and the profile. */
export async function getOwnImage(db: DbExecutor, ctx: ActorContext): Promise<string | null> {
  authorize(ctx, SELF);
  return ctx.kind === "user" ? selectUserImage(db, ctx.userId) : null;
}
