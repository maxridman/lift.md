import { and, eq, isNull } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { file } from "./schema";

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

export async function selectVerifiedFile(tx: DbExecutor, id: string, ownerModule: string) {
  const [row] = await tx
    .select()
    .from(file)
    .where(
      and(
        eq(file.id, id),
        eq(file.ownerModule, ownerModule),
        eq(file.uploadStatus, "verified"),
        isNull(file.deletedAt),
      ),
    );
  return row;
}
