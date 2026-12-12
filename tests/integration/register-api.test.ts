import { Writable } from "node:stream";

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { clientsList, elevatorsList } from "../../src/app/api/v1/register-lists";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { createApiRoute } from "../../src/platform/http/api";
import { newId } from "../../src/platform/ids";
import { createLogger } from "../../src/platform/logger";
import { createUser } from "../factories/identity";
import { openPeriods } from "../factories/billing";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 9 (plan row 9): the register list API over a real database.
 * 401 without a session, 403 without register.read, keyset cursors
 * round-trip through JSON, the limit is clamped to 200, fees only with
 * billing.read or register.fee.write.
 */
describeWithDb("register list API", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let current: UserActor | null;
  const marker = `Api${newId().slice(-6)}`;

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }
  const route = () =>
    createApiRoute({
      getActor: async () => current,
      logger: createLogger({
        level: "fatal",
        destination: new Writable({ write: (_c, _e, cb) => cb() }),
      }),
      newRequestId: newId,
    });
  const get = (path: string, which: "clients" | "elevators" = "clients") =>
    route()(
      new Request(`http://localhost/api/v1/${which}${path}`),
      which === "clients" ? clientsList(db) : elevatorsList(db),
    );

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "admin" }), PERMISSION_CODES);
    for (let i = 0; i < 5; i += 1) {
      const { id: clientId } = await createClient(db, admin, {
        legalName: `${marker} client ${i}`,
        legalAddress: "str. Test 1",
      });
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: i === 0 ? "commercial" : "residential",
        addressLine: `str. ${marker} ${i}`,
      });
      const { id: elevatorId } = await createElevator(db, admin, { buildingId });
      if (i === 0) {
        const { id: contractId } = await createContract(db, admin, {
          clientId,
          number: `${marker}-1`,
          signedOn: "2026-01-01",
          validFrom: "2026-01-01",
          idleFeePolicy: "pro_rata_calendar_days",
        });
        const { id: unitId } = await attachElevatorToContract(
          db,
          admin,
          {
            contractId,
            elevatorId,
            coverageFrom: "2026-01-01",
          },
          openPeriods,
        );
        await setMonthlyFee(
          db,
          admin,
          {
            contractUnitId: unitId,
            fromMonth: "2026-01",
            monthlyFeeBani: 123456,
          },
          openPeriods,
        );
      }
    }
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("answers 401 without a session and 403 without register.read", async () => {
    current = null;
    const anonymous = await get("?q=x");
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("content-type")).toContain("application/problem+json");
    current = actor(admin.userId, ["identity.self.manage"]);
    const forbidden = await get("?q=x");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: "forbidden" });
    expect((await get("", "elevators")).status).toBe(403);
  });

  it("pages clients with keyset cursors that round-trip", async () => {
    current = actor(admin.userId, ["register.read"]);
    const names: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await get(`?q=${marker}&limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        items: { legalName: string }[];
        nextCursor: string | null;
      };
      names.push(...body.items.map((c) => c.legalName));
      cursor = body.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(names).toEqual([0, 1, 2, 3, 4].map((i) => `${marker} client ${i}`));
    const bad = await get("?cursor=not-a-cursor");
    expect(bad.status).toBe(422);
  });

  it("clamps the limit to 200 and refuses a malformed one", async () => {
    current = actor(admin.userId, ["register.read"]);
    const big = await get("?limit=100000");
    expect(big.status).toBe(200);
    expect(((await big.json()) as { items: unknown[] }).items.length).toBeLessThanOrEqual(200);
    expect((await get("?limit=abc")).status).toBe(422);
  });

  it("shows the fee as a string only to who may see fees", async () => {
    current = actor(admin.userId, ["register.read"]);
    const hidden = (await (await get(`?q=${marker} 0`, "elevators")).json()) as {
      items: { monthlyFeeBani: string | null; contractNumber: string | null }[];
    };
    expect(hidden.items[0]).toMatchObject({ contractNumber: `${marker}-1`, monthlyFeeBani: null });
    current = actor(admin.userId, ["register.read", "billing.read"]);
    const shown = (await (await get(`?q=${marker} 0`, "elevators")).json()) as {
      items: { monthlyFeeBani: string | null }[];
    };
    expect(shown.items[0]!.monthlyFeeBani).toBe("123456");
  });
});
