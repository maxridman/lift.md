import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  actorForSession,
  deleteSavedView,
  getHomeLayout,
  getPreferences,
  saveView,
  setHomeLayout,
  setOwnLocale,
  setShellPreferences,
  setTablePreferences,
  setThemePreference,
} from "../../src/modules/identity";
import { type ActorContext, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { MAX_STORED_PREFERENCES, MAX_VIEWS_PER_TABLE } from "../../src/platform/prefs";
import { createSession, createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 7 (plan row 7): preferences live in the database per user, so they
 * follow the user to a second browser; saved views are per user and per table.
 * Preferences are settings, not business records: no audit rows.
 */
describeWithDb("user preferences", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ana: UserActor;
  let ion: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    ana = await actorFor(await createUserRow(db, { role: "accounting" }));
    ion = await actorFor(await createUserRow(db, { role: "servicing" }));
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function actorFor(userId: string): Promise<UserActor> {
    const token = await createSession(db, userId, new Date(Date.now() + 86_400_000), new Date());
    const actor = await actorForSession(db, {
      sessionToken: token,
      requestId: newId(),
      now: new Date(),
    });
    if (!actor) throw new Error("no actor");
    return actor;
  }

  const view = (name: string, q = "") => ({
    v: 1 as const,
    name,
    state: { q, sort: [{ id: "name", desc: true }], filters: { role: ["admin"] } },
    hiddenColumns: ["phone"],
  });

  it("starts empty and then returns what was stored, from a second session too", async () => {
    expect(await getPreferences(db, ana)).toEqual({
      shell: null,
      theme: null,
      tables: {},
      views: {},
    });

    await setShellPreferences(db, ana, { v: 1, sidebarCollapsed: true, density: "compact" });
    await setThemePreference(db, ana, { theme: "dark" });
    await setTablePreferences(db, ana, {
      tableId: "identity.users",
      prefs: { v: 1, hiddenColumns: ["phone"] },
    });

    const secondBrowser = await actorFor(ana.userId);
    expect(await getPreferences(db, secondBrowser)).toEqual({
      shell: { v: 1, sidebarCollapsed: true, density: "compact" },
      theme: "dark",
      tables: { "identity.users": { v: 1, hiddenColumns: ["phone"] } },
      views: {},
    });
    // Overwrite, not a second row.
    await setThemePreference(db, ana, { theme: "light" });
    expect((await getPreferences(db, ana)).theme).toBe("light");
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM audit.audit_log WHERE actor_id = ${ana.userId}`,
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("keeps each person's own start page and goes back to the default", async () => {
    const layout = { v: 1 as const, order: ["tasks", "news"], hidden: ["today"] };
    expect(await getHomeLayout(db, ana)).toBeNull();
    await setHomeLayout(db, ana, { layout });
    expect(await getHomeLayout(db, await actorFor(ana.userId))).toEqual(layout);
    expect(await getHomeLayout(db, ion)).toBeNull();

    await expect(
      setHomeLayout(db, ana, { layout: { ...layout, order: ["<script>"] } }),
    ).rejects.toThrow();
    await expect(
      setHomeLayout(db, ana, { layout: { ...layout, order: Array(41).fill("news") } }),
    ).rejects.toThrow();
    expect(await getHomeLayout(db, ana)).toEqual(layout);

    await setHomeLayout(db, ana, { layout: null });
    expect(await getHomeLayout(db, ana)).toBeNull();
    // Nothing stored: going back again is not an error.
    await setHomeLayout(db, ana, { layout: null });
  });

  it("keeps saved views per user and per table, and a same-name save replaces the view", async () => {
    await saveView(db, ana, { tableId: "identity.users", view: view("Admins") });
    await saveView(db, ana, { tableId: "identity.users", view: view("Admins", "ion") });
    await saveView(db, ana, { tableId: "identity.users", view: view("Recent") });
    await saveView(db, ana, { tableId: "register.clients", view: view("Admins") });

    const mine = await getPreferences(db, ana);
    expect(mine.views["identity.users"]?.map((v) => [v.name, v.state.q])).toEqual([
      ["Admins", "ion"],
      ["Recent", ""],
    ]);
    expect(mine.views["register.clients"]).toHaveLength(1);
    expect((await getPreferences(db, ion)).views).toEqual({});

    await deleteSavedView(db, ana, { tableId: "identity.users", name: "Recent" });
    expect((await getPreferences(db, ana)).views["identity.users"]).toHaveLength(1);
    await expect(
      deleteSavedView(db, ion, { tableId: "identity.users", name: "Admins" }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await getPreferences(db, ana)).views["identity.users"]).toHaveLength(1);
  });

  it(`refuses more than ${MAX_VIEWS_PER_TABLE} views on one table, also when saved at once`, async () => {
    const tableId = "register.elevators";
    await Promise.all(
      Array.from({ length: MAX_VIEWS_PER_TABLE + 3 }, (_, i) =>
        saveView(db, ion, { tableId, view: view(`V${i}`) }).catch((e: unknown) => e),
      ),
    );
    expect((await getPreferences(db, ion)).views[tableId]).toHaveLength(MAX_VIEWS_PER_TABLE);
    await expect(saveView(db, ion, { tableId, view: view("One more") })).rejects.toMatchObject({
      code: "too_many_views",
    });
    // Replacing an existing view is still allowed at the limit.
    await saveView(db, ion, { tableId, view: view("V0", "changed") });
  });

  it(`caps a user's table and view rows at ${MAX_STORED_PREFERENCES} in total`, async () => {
    const user = await actorFor(await createUserRow(db, { role: "accounting" }));
    await db.execute(sql`INSERT INTO identity.user_preference (user_id, scope, key, value)
      SELECT ${user.userId}, 'table', 't' || g, '{"v":1,"hiddenColumns":[]}'
        FROM generate_series(1, ${MAX_STORED_PREFERENCES}) g`);
    await expect(
      setTablePreferences(db, user, { tableId: "one.more", prefs: { v: 1, hiddenColumns: [] } }),
    ).rejects.toMatchObject({ code: "too_many_preferences" });
    await expect(saveView(db, user, { tableId: "t1", view: view("x") })).rejects.toMatchObject({
      code: "too_many_preferences",
    });
    // Updating a row that exists is still allowed, and shell prefs are not counted.
    await setTablePreferences(db, user, { tableId: "t1", prefs: { v: 1, hiddenColumns: ["a"] } });
    await setThemePreference(db, user, { theme: "dark" });
  });

  it("validates every value and ignores corrupt stored rows", async () => {
    await expect(setThemePreference(db, ana, { theme: "neon" as never })).rejects.toThrow();
    await expect(
      setTablePreferences(db, ana, { tableId: "bad id%", prefs: { v: 1, hiddenColumns: [] } }),
    ).rejects.toThrow();
    await expect(
      saveView(db, ana, { tableId: "identity.users", view: { ...view("x"), name: "" } }),
    ).rejects.toThrow();
    await db.execute(sql`INSERT INTO identity.user_preference (user_id, scope, key, value)
      VALUES (${ion.userId}, 'ui', 'theme', '"neon"'), (${ion.userId}, 'table', 'broken', '{"v":9}')`);
    const prefs = await getPreferences(db, ion);
    expect(prefs.theme).toBeNull();
    expect(prefs.tables).toEqual({});
  });

  it("stores the user's language, which emails also use, with an audit row", async () => {
    await setOwnLocale(db, ana, { locale: "ru" });
    const { rows } = await db.execute<{ locale: string }>(
      sql`SELECT locale FROM identity."user" WHERE id = ${ana.userId}`,
    );
    expect(rows[0]?.locale).toBe("ru");
    const audit = await db.execute<{ before: unknown; after: unknown }>(sql`
      SELECT before, after FROM audit.audit_log
       WHERE action = 'identity.user.locale' AND entity_id = ${ana.userId}`);
    expect(audit.rows).toEqual([{ before: { locale: "ro" }, after: { locale: "ru" } }]);
    // The same language again changes nothing and writes nothing.
    await setOwnLocale(db, ana, { locale: "ru" });
    const again = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'identity.user.locale'`);
    expect(again.rows[0]?.n).toBe(1);
    await expect(setOwnLocale(db, ana, { locale: "de" as never })).rejects.toThrow();
  });

  it("refuses an actor without identity.self.manage and the system actor", async () => {
    const without: ActorContext = { ...ana, permissions: new Set() };
    const system = systemActor("worker:test", ["identity.self.manage"], { requestId: newId() });
    const calls = [
      (c: ActorContext) => getPreferences(db, c),
      (c: ActorContext) =>
        setShellPreferences(db, c, { v: 1, sidebarCollapsed: false, density: "comfortable" }),
      (c: ActorContext) => setThemePreference(db, c, { theme: "dark" }),
      (c: ActorContext) =>
        setTablePreferences(db, c, { tableId: "a", prefs: { v: 1, hiddenColumns: [] } }),
      (c: ActorContext) => saveView(db, c, { tableId: "a", view: view("x") }),
      (c: ActorContext) => deleteSavedView(db, c, { tableId: "a", name: "x" }),
      (c: ActorContext) => setOwnLocale(db, c, { locale: "en" }),
    ];
    for (const call of calls) {
      await expect(call(without)).rejects.toMatchObject({ code: "forbidden" });
      await expect(call(system)).rejects.toMatchObject({ code: "forbidden" });
    }
  });
});
