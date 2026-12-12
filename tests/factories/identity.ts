import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";

import type { RoleCode } from "../../src/platform/actor";
import type { DbExecutor } from "../../src/platform/db/transaction";
import { newId } from "../../src/platform/ids";

/** Test-only builders for identity rows (docs/TESTING.md section 8). */
export async function createUser(
  db: DbExecutor,
  options: { id?: string; role?: RoleCode; deactivatedAt?: Date; email?: string } = {},
): Promise<string> {
  const id = options.id ?? newId();
  await db.execute(sql`
    INSERT INTO identity."user" (id, name, email, role_code, deactivated_at)
    VALUES (${id}, ${"Test " + id.slice(-6)}, ${options.email ?? `${id}@test.lift.local`},
            ${options.role ?? "accounting"}, ${options.deactivatedAt?.toISOString() ?? null})
  `);
  return id;
}

export async function createSession(
  db: DbExecutor,
  userId: string,
  expiresAt: Date,
  /** Last request on the session (its updated_at); defaults to an hour before expiry. */
  lastSeenAt: Date = new Date(expiresAt.getTime() - 3_600_000),
): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db.execute(sql`
    INSERT INTO identity.session (id, user_id, token, expires_at, updated_at)
    VALUES (${newId()}, ${userId}, ${token}, ${expiresAt.toISOString()}, ${lastSeenAt.toISOString()})
  `);
  return token;
}

export async function addOverride(
  db: DbExecutor,
  override: {
    userId: string;
    permission: string;
    effect: "grant" | "revoke";
    createdBy: string;
    expiresAt?: Date;
  },
): Promise<void> {
  await db.execute(sql`
    INSERT INTO identity.user_permission_override
      (user_id, permission_code, effect, reason, expires_at, created_by)
    VALUES (${override.userId}, ${override.permission}, ${override.effect}, 'test cover',
            ${override.expiresAt?.toISOString() ?? null}, ${override.createdBy})
  `);
}
