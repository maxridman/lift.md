import { z } from "zod";

import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { Forbidden } from "@/platform/problem";

import { qrScan } from "../db/schema";

/**
 * The QR scan log (docs/DATABASE.md section 4): who opened which elevator by
 * sticker and when. Append-only; it is itself the record, so it writes no
 * audit row. Location is not collected (ADR-018).
 */
const READ = "register.read" satisfies PermissionCode;

const scanSchema = z.object({
  elevatorId: z.uuid(),
  tagId: z.uuid(),
  userAgent: z.string().max(1000).nullable(),
});

export async function recordQrScan(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof scanSchema>,
): Promise<void> {
  authorize(ctx, READ);
  if (ctx.kind !== "user") throw new Forbidden(READ);
  const scan = scanSchema.parse(input);
  await db.insert(qrScan).values({
    elevatorId: scan.elevatorId,
    qrTagId: scan.tagId,
    userId: ctx.userId,
    userAgent: scan.userAgent?.slice(0, 300) ?? null,
  });
}
