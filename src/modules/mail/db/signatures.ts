import { eq } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { addressSignature, signatureTemplate } from "./schema";

/** Data access for signatures (service/signatures.ts). */
export async function selectCompanySignature(db: DbExecutor): Promise<string | null> {
  const [row] = await db
    .select({ html: signatureTemplate.html })
    .from(signatureTemplate)
    .where(eq(signatureTemplate.id, 1));
  return row?.html || null;
}

export async function selectAddressSignature(
  db: DbExecutor,
  address: string,
): Promise<string | null> {
  const [row] = await db
    .select({ body: addressSignature.body })
    .from(addressSignature)
    .where(eq(addressSignature.address, address));
  return row?.body ?? null;
}

export async function selectAddressSignatures(db: DbExecutor): Promise<Map<string, string>> {
  const rows = await db
    .select({ address: addressSignature.address, body: addressSignature.body })
    .from(addressSignature);
  return new Map(rows.map((r) => [r.address.toLowerCase(), r.body]));
}

export async function upsertCompanySignature(
  db: DbExecutor,
  row: { html: string; updatedBy: string; updatedAt: Date },
): Promise<void> {
  await db
    .insert(signatureTemplate)
    .values({ id: 1, ...row })
    .onConflictDoUpdate({ target: signatureTemplate.id, set: row });
}

export async function upsertAddressSignature(
  db: DbExecutor,
  address: string,
  row: { body: string; updatedBy: string; updatedAt: Date },
): Promise<void> {
  await db
    .insert(addressSignature)
    .values({ address, ...row })
    .onConflictDoUpdate({ target: addressSignature.address, set: row });
}

export async function deleteAddressSignature(db: DbExecutor, address: string): Promise<boolean> {
  const rows = await db
    .delete(addressSignature)
    .where(eq(addressSignature.address, address))
    .returning({ address: addressSignature.address });
  return rows.length === 1;
}
