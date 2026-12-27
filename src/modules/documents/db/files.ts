import { and, eq, gt, ilike, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

import { file } from "./schema";

/**
 * Scan statuses a person may be served (ADR-063): `clean`, or `skipped` for
 * files stored before scanning existed (the rescan reaches them) and files
 * the platform rendered itself.
 */
export const SERVABLE = ["clean", "skipped"];

/** Data access for documents.file; only the documents services call it. */
export async function insertFile(tx: DbExecutor, row: typeof file.$inferInsert): Promise<void> {
  await tx.insert(file).values(row);
}

export async function setUploadStatus(
  tx: DbExecutor,
  id: string,
  status: "verified" | "rejected",
): Promise<void> {
  await tx.update(file).set({ uploadStatus: status }).where(eq(file.id, id));
}

export async function selectVerifiedFile(
  tx: DbExecutor,
  id: string,
  ownerModule: string,
  options: { servable?: boolean } = {},
) {
  const [row] = await tx
    .select()
    .from(file)
    .where(
      and(
        eq(file.id, id),
        eq(file.ownerModule, ownerModule),
        eq(file.uploadStatus, "verified"),
        options.servable ? inArray(file.scanStatus, SERVABLE) : ne(file.scanStatus, "infected"),
        isNull(file.deletedAt),
      ),
    );
  return row;
}

/** A file row by id, whatever its status (the uploader's own view and the verifier). */
export async function selectFile(tx: DbExecutor, id: string) {
  const [row] = await tx
    .select()
    .from(file)
    .where(and(eq(file.id, id), isNull(file.deletedAt)));
  return row;
}

/** Locks a pending file for the verifier's final decision. */
export async function lockPendingFile(tx: DbExecutor, id: string) {
  const [row] = await tx
    .select()
    .from(file)
    .where(and(eq(file.id, id), eq(file.uploadStatus, "pending"), isNull(file.deletedAt)))
    .for("update");
  return row;
}

/** Verified files move to their final key; rejected ones keep the key their bytes were at. */
export async function finishVerification(
  tx: DbExecutor,
  id: string,
  outcome: { status: "verified"; objectKey: string } | { status: "rejected" },
): Promise<void> {
  await tx
    .update(file)
    .set(
      outcome.status === "verified"
        ? { uploadStatus: "verified", scanStatus: "not_scanned", objectKey: outcome.objectKey }
        : { uploadStatus: "rejected" },
    )
    .where(eq(file.id, id));
}

/** Marks the check as asked for; false when it already was (so it is queued once). */
export async function requestVerification(tx: DbExecutor, id: string, at: Date): Promise<boolean> {
  const rows = await tx
    .update(file)
    .set({ verifyRequestedAt: at })
    .where(and(eq(file.id, id), eq(file.uploadStatus, "pending"), isNull(file.verifyRequestedAt)))
    .returning({ id: file.id });
  return rows.length > 0;
}

export async function countPendingBy(tx: DbExecutor, userId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(file)
    .where(and(eq(file.uploadedBy, userId), eq(file.uploadStatus, "pending")));
  return row?.n ?? 0;
}

/** Pending files started before the cutoff: abandoned, or their check never finished. */
export async function lockStalePending(tx: DbExecutor, before: Date, limit: number) {
  return tx
    .select({ id: file.id, objectKey: file.objectKey })
    .from(file)
    .where(and(eq(file.uploadStatus, "pending"), lt(file.createdAt, before)))
    .orderBy(file.createdAt)
    .limit(limit)
    .for("update", { skipLocked: true });
}

/** Verified files of one module, readable when the actor holds that module's permission. */
export async function selectVerifiedIn(tx: DbExecutor, id: string, ownerModules: string[]) {
  const [row] = await tx
    .select()
    .from(file)
    .where(
      and(
        eq(file.id, id),
        inArray(file.ownerModule, ownerModules),
        eq(file.uploadStatus, "verified"),
        inArray(file.scanStatus, SERVABLE),
        isNull(file.deletedAt),
      ),
    );
  return row;
}

/** The given files of one module that this user uploaded and that were not rejected. */
export async function selectAttachable(
  tx: DbExecutor,
  ids: string[],
  ownerModule: string,
  uploadedBy: string,
) {
  return tx
    .select({ id: file.id })
    .from(file)
    .where(
      and(
        inArray(file.id, ids),
        eq(file.ownerModule, ownerModule),
        eq(file.uploadedBy, uploadedBy),
        inArray(file.uploadStatus, ["pending", "verified"]),
        isNull(file.deletedAt),
      ),
    );
}

/** Verified files of one module, by id. */
export async function selectVerifiedMany(
  tx: DbExecutor,
  ids: readonly string[],
  ownerModule: string,
) {
  if (ids.length === 0) return [];
  return tx
    .select({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
    })
    .from(file)
    .where(
      and(
        inArray(file.id, [...ids]),
        eq(file.ownerModule, ownerModule),
        eq(file.uploadStatus, "verified"),
        inArray(file.scanStatus, SERVABLE),
        isNull(file.deletedAt),
      ),
    );
}

/** Servable files among `ids` with `query` in the name, by name. */
export async function selectVerifiedByName(
  tx: DbExecutor,
  input: { ids: readonly string[]; ownerModule: string; query: string; limit: number },
): Promise<{ id: string; name: string; mimeType: string; sizeBytes: number }[]> {
  if (input.ids.length === 0) return [];
  return tx
    .select({
      id: file.id,
      name: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
    })
    .from(file)
    .where(
      and(
        // One array parameter: a long id list must not hit the parameter limit.
        sql`${file.id} = ANY(${sql.param([...input.ids])}::uuid[])`,
        ilike(file.originalName, `%${likeEscape(input.query)}%`),
        eq(file.ownerModule, input.ownerModule),
        eq(file.uploadStatus, "verified"),
        inArray(file.scanStatus, SERVABLE),
        isNull(file.deletedAt),
      ),
    )
    .orderBy(sql`lower(${file.originalName})`, file.id)
    .limit(input.limit);
}

/** Locks a verified file for its scan result. */
export async function lockFileForScan(tx: DbExecutor, id: string) {
  const [row] = await tx
    .select()
    .from(file)
    .where(and(eq(file.id, id), eq(file.uploadStatus, "verified"), isNull(file.deletedAt)))
    .for("update");
  return row;
}

export async function setScanStatus(
  tx: DbExecutor,
  id: string,
  status: "clean" | "infected" | "skipped",
): Promise<void> {
  await tx.update(file).set({ scanStatus: status }).where(eq(file.id, id));
}

/** Verified files still waiting for a scan after the cursor, in id (time) order. */
export async function selectUnscanned(
  tx: DbExecutor,
  statuses: readonly ("not_scanned" | "skipped")[],
  options: { after?: string; limit: number },
) {
  return tx
    .select({ id: file.id })
    .from(file)
    .where(
      and(
        eq(file.uploadStatus, "verified"),
        inArray(file.scanStatus, [...statuses]),
        isNull(file.deletedAt),
        options.after ? gt(file.id, options.after) : undefined,
      ),
    )
    .orderBy(file.id)
    .limit(options.limit);
}

/**
 * Moves verified, servable files of one module to another; answers the ids
 * moved (a file already moved, or not servable, is left out).
 */
export async function transferOwner(
  tx: DbExecutor,
  ids: readonly string[],
  from: string,
  to: string,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .update(file)
    .set({ ownerModule: to })
    .where(
      and(
        inArray(file.id, [...ids]),
        eq(file.ownerModule, from),
        eq(file.uploadStatus, "verified"),
        inArray(file.scanStatus, SERVABLE),
        isNull(file.deletedAt),
      ),
    )
    .returning({ id: file.id });
  return rows.map((r) => r.id);
}

/** Marks files of one module as deleted and drops their names; answers the ids it marked. */
export async function markDeleted(
  tx: DbExecutor,
  ids: readonly string[],
  ownerModule: string,
  at: Date,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .update(file)
    .set({ deletedAt: at, originalName: "deleted" })
    .where(
      and(inArray(file.id, [...ids]), eq(file.ownerModule, ownerModule), isNull(file.deletedAt)),
    )
    .returning({ id: file.id });
  return rows.map((r) => r.id);
}

/** The object of a deleted file; nothing for a file in use. */
export async function selectDeletedKey(tx: DbExecutor, id: string): Promise<string | null> {
  const [row] = await tx
    .select({ objectKey: file.objectKey })
    .from(file)
    .where(and(eq(file.id, id), isNotNull(file.deletedAt)));
  return row?.objectKey ?? null;
}
