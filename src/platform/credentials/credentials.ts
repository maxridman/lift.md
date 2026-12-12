import { eq, sql } from "drizzle-orm";

import type { SecretBox } from "@/platform/crypto";
import type { DbExecutor } from "@/platform/db/transaction";
import { integrationCredential } from "@/platform/db/schema";

/**
 * Integration secrets in `platform.integration_credential` (docs/SECURITY.md
 * section 4): the secret is sealed with AES-256-GCM, bound to
 * `integration:<provider>`; `meta` holds only non-secret settings (user
 * name, endpoint). No permission check here: the owning module's service
 * authorizes first, and nothing here logs or returns the secret except
 * `openCredential`.
 */
export interface CredentialMeta {
  provider: string;
  meta: Record<string, unknown>;
  rotatedAt: Date;
  rotatedBy: string;
}

const context = (provider: string) => `integration:${provider}`;

export async function readCredentialMeta(
  db: DbExecutor,
  provider: string,
): Promise<CredentialMeta | null> {
  const [row] = await db
    .select({
      provider: integrationCredential.provider,
      meta: integrationCredential.meta,
      rotatedAt: integrationCredential.rotatedAt,
      rotatedBy: integrationCredential.rotatedBy,
    })
    .from(integrationCredential)
    .where(eq(integrationCredential.provider, provider));
  return row ? { ...row, meta: (row.meta ?? {}) as Record<string, unknown> } : null;
}

/** The meta and the opened secret, or null when the provider isn't set up. */
export async function openCredential(
  db: DbExecutor,
  box: SecretBox,
  provider: string,
): Promise<{ meta: Record<string, unknown>; secret: string } | null> {
  const [row] = await db
    .select()
    .from(integrationCredential)
    .where(eq(integrationCredential.provider, provider));
  if (!row) return null;
  const secret = box.open(
    { ciphertext: row.ciphertext, nonce: row.nonce, keyVersion: row.keyVersion },
    context(provider),
  );
  return { meta: (row.meta ?? {}) as Record<string, unknown>, secret };
}

/**
 * Stores the provider's settings. `secret: null` keeps the stored secret
 * (changing only the meta); a first save needs a secret.
 */
export async function writeCredential(
  db: DbExecutor,
  box: SecretBox,
  a: {
    provider: string;
    secret: string | null;
    meta: Record<string, unknown>;
    by: string;
    at: Date;
  },
): Promise<"created" | "updated"> {
  if (a.secret === null) {
    const rows = await db
      .update(integrationCredential)
      .set({ meta: a.meta, rotatedAt: a.at, rotatedBy: a.by })
      .where(eq(integrationCredential.provider, a.provider))
      .returning({ provider: integrationCredential.provider });
    if (rows.length !== 1) throw new Error(`no stored secret for ${a.provider}`);
    return "updated";
  }
  const sealed = box.seal(a.secret, context(a.provider));
  const [row] = await db
    .insert(integrationCredential)
    .values({
      provider: a.provider,
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      keyVersion: sealed.keyVersion,
      meta: a.meta,
      rotatedAt: a.at,
      rotatedBy: a.by,
    })
    .onConflictDoUpdate({
      target: integrationCredential.provider,
      set: {
        ciphertext: sealed.ciphertext,
        nonce: sealed.nonce,
        keyVersion: sealed.keyVersion,
        meta: a.meta,
        rotatedAt: a.at,
        rotatedBy: a.by,
      },
    })
    .returning({ inserted: sql<boolean>`xmax = 0` });
  return row?.inserted ? "created" : "updated";
}
