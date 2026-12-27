import type { FileSummary } from "@/modules/documents";
import { actorOnBehalfOf } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Forbidden, NotFound } from "@/platform/problem";

import type { LinkRow } from "../db/links";
import { allows, type Space } from "../engine/access";
import { describe, resolve, resolveEntry } from "./place";
import * as q from "../db/files";

/**
 * What a link opens, seen with the rights its author has now (ADR-111).
 * Checked on every request, so a link stops by itself when its target is
 * deleted, or its author is deactivated or may no longer share it.
 */
export type LinkTarget =
  | { kind: "file"; space: Space; id: string; fileId: string; file: FileSummary | null }
  | { kind: "folder"; space: Space; id: string; ownerId: string | null; name: string };

type Pointer = Pick<LinkRow, "entryId" | "folderId">;

/** The live target `userId` may share: their own file, or a shared one they manage. Null otherwise. */
export async function shareableTarget(
  db: DbExecutor,
  ctx: ActorContext,
  userId: string,
  { entryId, folderId }: Pointer,
): Promise<LinkTarget | null> {
  if (!can(ctx, "files.link.create")) return null;
  try {
    if (entryId) {
      const { row, r } = await resolveEntry(db, ctx, userId, entryId);
      if (!allows(r.level, "manage")) return null;
      const file = (await describe(db, ctx, [row.fileId])).get(row.fileId) ?? null;
      return { kind: "file", space: r.space, id: row.id, fileId: row.fileId, file };
    }
    const folder = folderId ? await q.selectLiveFolder(db, folderId) : null;
    if (!folder) return null;
    const r = await resolve(db, ctx, userId, folder.space as Space, folder.id);
    if (!allows(r.level, "manage")) return null;
    return {
      kind: "folder",
      space: r.space,
      id: folder.id,
      ownerId: folder.ownerId,
      name: folder.name,
    };
  } catch (error) {
    if (error instanceof NotFound || error instanceof Forbidden) return null;
    throw error;
  }
}

/** The link's author as an actor, with today's permissions; null once deactivated. */
export function authorOf(
  db: DbExecutor,
  link: Pick<LinkRow, "createdBy">,
  now: Date,
): Promise<ActorContext | null> {
  return actorOnBehalfOf(db, {
    userId: link.createdBy,
    job: "files.link",
    requestId: newId(),
    now,
  });
}
