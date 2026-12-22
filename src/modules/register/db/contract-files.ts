import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { client, contract, contractFile } from "./schema";

/**
 * Data access for contract files (ADR-101). Register tables only: the
 * names, types and sizes of the files come from the documents module
 * (`describeFiles`), never from a join here.
 */
export type ContractFileRow = typeof contractFile.$inferSelect;

export async function insertContractFiles(
  db: DbExecutor,
  rows: (typeof contractFile.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await db.insert(contractFile).values(rows);
}

/** Live files of the given contracts, signed copy first, then oldest first. */
export async function selectLiveContractFiles(
  db: DbExecutor,
  contractIds: readonly string[],
): Promise<ContractFileRow[]> {
  if (contractIds.length === 0) return [];
  return db
    .select()
    .from(contractFile)
    .where(and(inArray(contractFile.contractId, [...contractIds]), isNull(contractFile.removedAt)))
    .orderBy(
      asc(contractFile.contractId),
      sql`${contractFile.isSignedCopy} DESC`,
      asc(contractFile.createdAt),
    );
}

export async function selectLiveContractFile(
  db: DbExecutor,
  contractId: string,
  fileId: string,
): Promise<ContractFileRow | undefined> {
  const [row] = await db
    .select()
    .from(contractFile)
    .where(
      and(
        eq(contractFile.fileId, fileId),
        eq(contractFile.contractId, contractId),
        isNull(contractFile.removedAt),
      ),
    )
    .for("update")
    .limit(1);
  return row;
}

/** Ids among `fileIds` already attached to a contract (removed included: a file id is used once). */
export async function selectAttachedFileIds(
  db: DbExecutor,
  fileIds: readonly string[],
): Promise<string[]> {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: contractFile.fileId })
    .from(contractFile)
    .where(inArray(contractFile.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}

/** Clears the live signed copy of a contract, except `keepFileId`; returns the cleared file id. */
export async function clearSignedCopy(
  db: DbExecutor,
  contractId: string,
  keepFileId?: string,
): Promise<string | undefined> {
  const rows = await db
    .update(contractFile)
    .set({ isSignedCopy: false })
    .where(
      and(
        eq(contractFile.contractId, contractId),
        eq(contractFile.isSignedCopy, true),
        isNull(contractFile.removedAt),
        keepFileId ? ne(contractFile.fileId, keepFileId) : undefined,
      ),
    )
    .returning({ fileId: contractFile.fileId });
  return rows[0]?.fileId;
}

export async function updateContractFileRow(
  db: DbExecutor,
  fileId: string,
  set: Partial<typeof contractFile.$inferInsert>,
): Promise<void> {
  await db.update(contractFile).set(set).where(eq(contractFile.fileId, fileId));
}

/** Every contract with its number, client and live file ids, for the bulk upload preview. */
export async function selectContractFileTargets(db: DbExecutor) {
  const result = await db.execute<{
    contract_id: string;
    number: string;
    client_id: string;
    client_name: string;
    status: string;
    file_ids: string[];
    has_signed_copy: boolean;
  }>(sql`
    SELECT c.id AS contract_id, c.number, c.client_id, c.status,
           coalesce(cl.short_name, cl.legal_name) AS client_name,
           coalesce(array_agg(f.file_id) FILTER (WHERE f.file_id IS NOT NULL), '{}') AS file_ids,
           coalesce(bool_or(f.is_signed_copy), false) AS has_signed_copy
      FROM ${contract} c
      JOIN ${client} cl ON cl.id = c.client_id
      LEFT JOIN ${contractFile} f ON f.contract_id = c.id AND f.removed_at IS NULL
     GROUP BY c.id, cl.id
     ORDER BY c.number`);
  return result.rows.map((r) => ({
    contractId: r.contract_id,
    number: r.number,
    clientId: r.client_id,
    clientName: r.client_name,
    status: r.status,
    fileIds: r.file_ids,
    hasSignedCopy: r.has_signed_copy,
  }));
}
