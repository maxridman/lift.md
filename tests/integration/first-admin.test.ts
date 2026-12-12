import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createAuth, createFirstAdmin } from "../../src/modules/identity";
import { createSecretBox } from "../../src/platform/crypto";
import { DomainError } from "../../src/platform/problem";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** `pnpm admin:create` (plan row 5): the first admin only, audited, set-password email queued. */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));

describeWithDb("first admin from the command line", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const auth = () =>
    createAuth({ db, secret: randomBytes(32).toString("hex"), appUrl: APP_URL, box });

  it("creates one admin with an audit row and a set-password email, then refuses a second", async () => {
    const id = await createFirstAdmin(
      db,
      auth(),
      { name: "Max", email: "max@lift.local", locale: "ru" },
      { box, appUrl: APP_URL },
    );
    const { rows } = await db.execute<{ role_code: string; locale: string }>(
      sql`SELECT role_code, locale FROM identity."user" WHERE id = ${id}`,
    );
    expect(rows[0]).toEqual({ role_code: "global_admin", locale: "ru" });
    const audit = await db.execute<{ actor_label: string }>(
      sql`SELECT actor_label FROM audit.audit_log WHERE entity_id = ${id} AND action = 'identity.user.create'`,
    );
    expect(audit.rows[0]?.actor_label).toBe("cli:admin-create");
    const delivery = await db.execute<{ template: string; recipient: string }>(
      sql`SELECT template, recipient FROM notifications.delivery`,
    );
    expect(delivery.rows).toEqual([
      { template: "identity.set_password", recipient: "max@lift.local" },
    ]);

    const second = createFirstAdmin(
      db,
      auth(),
      { name: "Other", email: "other@lift.local" },
      { box, appUrl: APP_URL },
    );
    await expect(second).rejects.toBeInstanceOf(DomainError);
    await expect(second).rejects.toMatchObject({ code: "admin_exists" });
  });

  it("re-sends the link to an admin who never set a password, and refuses once one is set", async () => {
    const first = await db.execute<{ id: string }>(
      sql`SELECT id FROM identity."user" WHERE email = 'max@lift.local'`,
    );
    const again = await createFirstAdmin(
      db,
      auth(),
      { name: "Max", email: "MAX@lift.local" },
      { box, appUrl: APP_URL },
    );
    expect(again).toBe(first.rows[0]!.id);
    const links = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM notifications.delivery WHERE recipient ILIKE 'max@lift.local'`,
    );
    expect(links.rows[0]!.n).toBe(2);
    const audit = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM audit.audit_log
            WHERE entity_id = ${again} AND action = 'identity.password_link.reissue'`,
    );
    expect(audit.rows[0]!.n).toBe(1);

    await db.execute(sql`INSERT INTO identity.account (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (gen_random_uuid(), ${again}, 'credential', ${again}, 'x', now(), now())`);
    await expect(
      createFirstAdmin(
        db,
        auth(),
        { name: "Max", email: "max@lift.local" },
        { box, appUrl: APP_URL },
      ),
    ).rejects.toMatchObject({ code: "admin_exists" });
  });

  it("refuses an invalid email", async () => {
    await expect(
      createFirstAdmin(db, auth(), { name: "X", email: "nope" }, { box, appUrl: APP_URL }),
    ).rejects.toThrow();
  });
});
