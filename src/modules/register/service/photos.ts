import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable, type UploadPolicy } from "@/modules/documents";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { selectElevator, updateElevatorRow } from "../db/register";
import { actingUserId, type Deps, nowOf } from "./common";

/**
 * The lift's own photo (Max, 2026-12-14: "optional profile photo of
 * particular elevator"), shown on top of its phone and register pages. Set
 * or replaced from a phone or the office with `register.elevator.photo`;
 * the old file stays stored (the audit names both). Photos have their own
 * owner key, `liftphoto`, so register readers can see them while the
 * register's import files stay behind `register.import` (composition
 * `fileAccess`).
 */
const PHOTO = "register.elevator.photo" satisfies PermissionCode;

export const ELEVATOR_PHOTOS: UploadPolicy = {
  ownerModule: "liftphoto",
  permission: PHOTO,
  allowedTypes: ["jpg", "png", "webp", "heic"],
};

export const setElevatorPhotoSchema = z.object({
  elevatorId: z.uuid(),
  /** null removes the photo. */
  fileId: z.uuid().nullable(),
});

export async function setElevatorPhoto(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setElevatorPhotoSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, PHOTO);
  const data = setElevatorPhotoSchema.parse(input);
  const by = actingUserId(ctx, PHOTO);
  await db.transaction(async (tx) => {
    const before = await selectElevator(tx, data.elevatorId, true);
    if (!before || before.archivedAt) throw new NotFound();
    if (data.fileId === before.photoFileId) return;
    if (data.fileId) await assertAttachable(tx, ctx, { fileIds: [data.fileId] }, ELEVATOR_PHOTOS);
    await updateElevatorRow(tx, data.elevatorId, {
      photoFileId: data.fileId,
      updatedAt: nowOf(deps),
      updatedBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.elevator.photo",
      entityType: "elevator",
      entityId: data.elevatorId,
      before: { photoFileId: before.photoFileId },
      after: { photoFileId: data.fileId },
    });
  });
}
