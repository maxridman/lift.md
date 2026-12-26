import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import type { SafetyKind } from "../engine/safety";
import { lineCertificate, purchaseRequestLine } from "./schema";

/** Data access for safety parts and their certificates (ADR-106 step 1b). */

export type CertificateRow = typeof lineCertificate.$inferSelect;

export async function setLineSafetyKind(tx: Tx, lineId: string, kind: SafetyKind): Promise<void> {
  await tx
    .update(purchaseRequestLine)
    .set({ safetyKind: kind })
    .where(eq(purchaseRequestLine.id, lineId));
}

/** The certificates that weren't removed, oldest first. */
export async function selectCertificates(
  db: DbExecutor,
  lineIds: readonly string[],
): Promise<CertificateRow[]> {
  if (lineIds.length === 0) return [];
  return db
    .select()
    .from(lineCertificate)
    .where(
      and(inArray(lineCertificate.requestLineId, [...lineIds]), isNull(lineCertificate.removedAt)),
    )
    .orderBy(asc(lineCertificate.createdAt), asc(lineCertificate.fileId));
}

/** Whether any of the files was ever attached (removed included: a file id is used once). */
export async function anyCertificateUsed(
  db: DbExecutor,
  fileIds: readonly string[],
): Promise<boolean> {
  const rows = await db
    .select({ fileId: lineCertificate.fileId })
    .from(lineCertificate)
    .where(inArray(lineCertificate.fileId, [...fileIds]))
    .limit(1);
  return rows.length > 0;
}

export async function insertCertificates(
  tx: Tx,
  rows: (typeof lineCertificate.$inferInsert)[],
): Promise<void> {
  await tx.insert(lineCertificate).values(rows);
}

export async function removeCertificateRow(
  tx: Tx,
  fileId: string,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(lineCertificate)
    .set({ removedAt: at, removedBy: by })
    .where(eq(lineCertificate.fileId, fileId));
}
