import { randomBytes } from "node:crypto";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { seedDemoTelegram } from "../../scripts/seed/demo-telegram";
import { periodLock } from "../../src/composition";
import { createAuth, syncCatalog } from "../../src/modules/identity";
import { createProject } from "../../src/modules/projects";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { listQueries, listTelegramGroups, listTelegramUsers } from "../../src/modules/telegram";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* M5 phase 10: the demo Telegram groups and reports load through the bot's own services, once. */
describeWithDb("demo Telegram seed", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const box = createSecretBox(new Map([[1, randomBytes(32)]]));
  const appUrl = "http://localhost:3000";

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    let firstClient = "";
    let firstBuilding = "";
    for (let i = 0; i < 3; i++) {
      const { id: clientId } = await createClient(db, admin, {
        legalName: `Demo Telegram Client ${i} SRL`,
        legalAddress: "str. Demo 1, Chișinău",
      });
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: "residential",
        addressLine: `str. Demo ${i + 10}`,
      });
      await createElevator(db, admin, { buildingId, entrance: "1" });
      firstClient ||= clientId;
      firstBuilding ||= buildingId;
    }
    await createProject(db, admin, {
      title: "Demo montaj bloc",
      clientId: firstClient,
      buildingId: firstBuilding,
    });
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("links two staff, approves two groups and leaves reports in every review state, once", async () => {
    const auth = createAuth({ db, secret: randomBytes(32).toString("hex"), appUrl, box });
    const deps = { auth, box, appUrl, servicing: { periodLock } };
    // Midday in Chisinau, so the demo's four hours of reports fall on one day.
    const midday = new Date();
    midday.setUTCHours(10, 0, 0, 0);
    expect(await seedDemoTelegram(db, admin, deps, midday)).toEqual({
      skipped: false,
      reports: 5,
      confirmed: 1,
      rejected: 1,
    });

    const groups = await listTelegramGroups(db, admin);
    expect(groups.map((g) => [g.title, g.status, g.context])).toEqual(
      expect.arrayContaining([
        ["Demo: Mentenanță", "approved", "maintenance"],
        ["Demo: Montaj", "approved", "installation"],
      ]),
    );
    const users = await listTelegramUsers(db, admin, {});
    expect(users).toHaveLength(2);
    const maintenance = await listQueries(db, admin, { section: "maintenance" });
    // Both open lift reports are on the same lift and day, so they share one visit (one query).
    expect(maintenance.reports).toHaveLength(1);
    expect(maintenance.reports[0]!.entries).toHaveLength(2);
    expect(maintenance.reports.every((r) => r.senderName === "Demo Ion")).toBe(true);
    const installation = await listQueries(db, admin, { section: "installation" });
    expect(installation.reports).toHaveLength(1);
    expect(installation.reports[0]!.target.kind).toBe("project");

    expect((await seedDemoTelegram(db, admin, deps, midday)).skipped).toBe(true);
  });
});
