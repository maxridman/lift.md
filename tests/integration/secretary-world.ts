import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";

import {
  PERMISSION_CODES,
  type PermissionCode,
  type RoleCode,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createSession, createUser } from "../factories/identity";

/** A signed-in member of staff, as the app builds them from the session. */
export async function signedIn(
  db: NodePgDatabase,
  role: RoleCode = "global_admin",
  permissions: readonly PermissionCode[] = PERMISSION_CODES,
): Promise<UserActor & { sessionId: string }> {
  const userId = await createUser(db, { role });
  await db.execute(sql`UPDATE identity."user" SET name = 'Ion Popescu' WHERE id = ${userId}`);
  const token = await createSession(db, userId, new Date(Date.now() + 86_400_000));
  const { rows } = await db.execute<{ id: string }>(
    sql`SELECT id FROM identity.session WHERE token = ${token}`,
  );
  return {
    kind: "user",
    userId,
    sessionId: rows[0]!.id,
    name: "Ion Popescu",
    role,
    permissions: new Set(permissions),
    requestId: newId(),
  };
}
