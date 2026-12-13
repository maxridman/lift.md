import { Client } from "pg";

import { randomUUID } from "node:crypto";

import { ensureAppLogin } from "../../src/platform/db/app-login";
import { createJobs, JOBS_SCHEMA } from "../../src/platform/jobs";
import {
  adminQuery,
  createMigratedDatabase,
  describeWithDb,
  type TempDatabase,
  uniqueName,
} from "./db";

/**
 * Phase 5 (plan step 2): the migrate step creates the app's login role, a
 * member of lift_app with no other powers, and rotates its password on every
 * run. Production then connects as that login, never as the owner.
 */
function loginUrl(databaseUrl: string, role: string, password: string): string {
  const parsed = new URL(databaseUrl);
  parsed.username = role;
  parsed.password = password;
  return parsed.toString();
}

async function as<T>(url: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

describeWithDb("app login role", () => {
  let database: TempDatabase;
  const login = uniqueName("it_applogin");

  beforeAll(async () => {
    database = await createMigratedDatabase();
  });

  afterAll(async () => {
    await database?.drop();
    await adminQuery(`DROP ROLE IF EXISTS ${login}`);
  });

  it("creates a login in lift_app that can read and write but not change the schema", async () => {
    const password = randomUUID();
    await as(database.url, (owner) => ensureAppLogin(owner, { login, password }));

    const url = loginUrl(database.url, login, password);
    const facts = await as(url, async (app) => {
      const { rows } = await app.query<{
        member: boolean;
        superuser: boolean;
        createrole: boolean;
        createdb: boolean;
      }>(`SELECT pg_has_role(current_user, 'lift_app', 'MEMBER') AS member,
                 r.rolsuper AS superuser, r.rolcreaterole AS createrole, r.rolcreatedb AS createdb
            FROM pg_roles r WHERE r.rolname = current_user`);
      return rows[0]!;
    });
    expect(facts).toEqual({ member: true, superuser: false, createrole: false, createdb: false });

    await as(url, async (app) => {
      await expect(app.query("SELECT count(*) FROM identity.role")).resolves.toBeDefined();
      await expect(app.query("CREATE TABLE identity.it_forbidden (id int)")).rejects.toThrow(
        /permission denied/,
      );
      await expect(app.query("DROP TABLE identity.role")).rejects.toThrow(/must be owner/);
    });
  });

  it("rotates the password on the next run and the old one stops working", async () => {
    const first = randomUUID();
    const second = randomUUID();
    await as(database.url, (owner) => ensureAppLogin(owner, { login, password: first }));
    await as(database.url, (owner) => ensureAppLogin(owner, { login, password: second }));

    await expect(
      as(loginUrl(database.url, login, first), (c) => c.query("SELECT 1")),
    ).rejects.toThrow();
    await expect(
      as(loginUrl(database.url, login, second), (c) => c.query("SELECT 1")),
    ).resolves.toBeDefined();
  });

  it("refuses an unsafe login name or a short password", async () => {
    await as(database.url, async (owner) => {
      await expect(
        ensureAppLogin(owner, { login: "x; DROP ROLE lift_app", password: randomUUID() }),
      ).rejects.toThrow(/login name/);
      await expect(
        ensureAppLogin(owner, { login: "postgres", password: randomUUID() }),
      ).rejects.toThrow(/login name/);
      await expect(ensureAppLogin(owner, { login, password: "short" })).rejects.toThrow(/password/);
    });
  });

  // Regression (CI auth e2e, 2026-12-13): pg-boss's scheduler calls
  // create_queue('__pgboss__send-it') on every start, so a worker on the app
  // login failed with "permission denied for function create_queue".
  it("lets a worker on the app login start pg-boss with its scheduler, but not create a job table", async () => {
    const password = randomUUID();
    await as(database.url, (owner) => ensureAppLogin(owner, { login, password }));
    const url = loginUrl(database.url, login, password);

    const boss = createJobs(url, { supervise: true, schedule: true });
    boss.on("error", () => undefined);
    await boss.start();
    try {
      expect(await boss.getQueue("__pgboss__send-it")).toBeTruthy();
    } finally {
      await boss.stop({ graceful: false });
    }

    await expect(
      as(url, (app) =>
        app.query(
          `SELECT ${JOBS_SCHEMA}.create_queue('it-rogue', '{"partition":"true","policy":"standard"}'::jsonb)`,
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
