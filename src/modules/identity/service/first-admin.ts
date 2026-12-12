import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { systemActor } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict } from "@/platform/problem";

import type { Auth } from "../auth/config";
import { issueSetPasswordLink } from "../auth/set-password";
import { countActiveAdmins, findAdminWithoutPassword, insertUser } from "../db/users";

/**
 * The first administrator, a global admin (ADR-043), from the command line only (`pnpm admin:create`,
 * docs/SECURITY.md section 1), never through the web. Refused once an active
 * admin exists; later users are created by admins in the app (phase 6).
 * The new admin gets a set-password email through the worker. Run again with
 * the same email before a password is set, it sends a fresh link instead, so
 * a lost or failed email can't lock the company out.
 */
const inputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.email().max(320),
  locale: z.enum(["ro", "ru", "en"]).default("ro"),
});

export async function createFirstAdmin(
  db: Db,
  auth: Auth,
  input: z.input<typeof inputSchema>,
  deps: { box: SecretBox; appUrl: string },
): Promise<string> {
  const { name, email, locale } = inputSchema.parse(input);
  const actor = systemActor("cli:admin-create", [], { requestId: newId() });
  const target = await db.transaction(async (tx) => {
    // One at a time: two concurrent runs can't both see "no admin yet".
    await tx.execute(`SELECT pg_advisory_xact_lock(hashtext('identity.first_admin'))`);
    if ((await countActiveAdmins(tx)) > 0) {
      const pending = await findAdminWithoutPassword(tx, email);
      if (!pending) throw new Conflict("admin_exists");
      await recordAudit(tx, actor, {
        action: "identity.password_link.reissue",
        entityType: "user",
        entityId: pending.id,
      });
      return { userId: pending.id, email, locale: pending.locale as typeof locale };
    }
    const id = newId();
    await insertUser(tx, { id, name, email, roleCode: "global_admin", locale });
    await recordAudit(tx, actor, {
      action: "identity.user.create",
      entityType: "user",
      entityId: id,
      after: { role: "global_admin", locale },
    });
    return { userId: id, email, locale };
  });
  await issueSetPasswordLink(auth, db, actor, target, deps);
  return target.userId;
}
