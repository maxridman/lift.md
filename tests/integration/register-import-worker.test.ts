import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  getImportBatch,
  IMPORT_COMMIT_REQUESTED,
  IMPORT_REQUESTED,
  requestImportCommit,
  startRegisterImport,
} from "../../src/modules/register";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { poolConfig } from "../../src/platform/db";
import type { Db } from "../../src/platform/db/transaction";
import { newId } from "../../src/platform/ids";
import {
  commitImportHandler,
  validateImportHandler,
} from "../../src/worker/handlers/register-import";
import { subscribersOf } from "../../src/worker/subscriptions";
import { createUser } from "../factories/identity";
import { openPeriods } from "../factories/billing";
import { importWorkbook, registerFixture } from "../factories/register-import";
import {
  adminQuery,
  createMigratedDatabase,
  describeWithDb,
  type TempDatabase,
  uniqueName,
} from "./db";

/**
 * M1 phase 10: the import jobs as the worker runs them, logged in as
 * lift_app (proves the grants): the upload event reaches the dry run, the
 * commit runs on the user's behalf, and a deactivated user's commit stops.
 */
const PASSWORD = randomUUID();

describeWithDb("register import worker jobs", () => {
  let database: TempDatabase;
  const appLogin = uniqueName("it_imp");
  let pool: Pool;
  let owner: Pool;
  let db: Db;
  let user: UserActor;
  const storage = createFakeStorage();

  beforeAll(async () => {
    database = await createMigratedDatabase();
    await adminQuery(`CREATE ROLE ${appLogin} LOGIN PASSWORD '${PASSWORD}' IN ROLE lift_app`);
    await adminQuery(`GRANT CONNECT ON DATABASE ${database.name} TO ${appLogin}`);
    const url = new URL(database.url);
    url.username = appLogin;
    url.password = PASSWORD;
    pool = new Pool({ ...poolConfig(url.toString()), max: 4 });
    db = drizzle(pool);
    owner = new Pool({ connectionString: database.url, max: 2 });
    const userId = await createUser(drizzle(owner), { role: "global_admin" });
    user = {
      kind: "user",
      userId,
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await pool?.end();
    await owner?.end();
    await database?.drop();
    await adminQuery(`DROP ROLE IF EXISTS ${appLogin}`);
  });

  async function lastEvent(type: string, batchId: string) {
    const { rows } = await db.execute<{ event_id: string; payload: Record<string, unknown> }>(sql`
      SELECT event_id, payload FROM platform.outbox
      WHERE event_type = ${type} AND aggregate_id = ${batchId} ORDER BY occurred_at DESC, id DESC LIMIT 1`);
    return { eventId: rows[0]!.event_id, payload: rows[0]!.payload };
  }

  it("routes the events to the import queues", () => {
    expect(subscribersOf(IMPORT_REQUESTED)).toEqual(["register.import.validate"]);
    expect(subscribersOf(IMPORT_COMMIT_REQUESTED)).toEqual(["register.import.commit"]);
  });

  it("dry-runs and commits through the job handlers as lift_app", async () => {
    const bytes = await importWorkbook(registerFixture("W1", 2, 2));
    const { batchId } = await startRegisterImport(db, user, storage, {
      originalName: "r.xlsx",
      bytes,
    });
    const validate = validateImportHandler(db, storage, 2);
    const job = { data: await lastEvent(IMPORT_REQUESTED, batchId), retryCount: 0 };
    expect(await validate(job)).toBe("validated");
    expect(await validate(job)).toBe("skipped");

    await requestImportCommit(db, user, { batchId });
    const commit = commitImportHandler(db, 2, openPeriods);
    const commitJob = { data: await lastEvent(IMPORT_COMMIT_REQUESTED, batchId), retryCount: 0 };
    expect(await commit(commitJob)).toBe("committed");
    expect(await commit(commitJob)).toBe("skipped");
    expect((await getImportBatch(db, user, batchId)).status).toBe("committed");
  });

  it("stops a commit for a user deactivated after asking", async () => {
    const bytes = await importWorkbook(registerFixture("W2", 1, 1));
    const { batchId } = await startRegisterImport(db, user, storage, {
      originalName: "r.xlsx",
      bytes,
    });
    await validateImportHandler(
      db,
      storage,
      2,
    )({
      data: await lastEvent(IMPORT_REQUESTED, batchId),
      retryCount: 0,
    });
    const other = await createUser(drizzle(owner), { role: "accounting" });
    const asker = { ...user, userId: other };
    await requestImportCommit(db, asker, { batchId });
    await owner.query(`UPDATE identity."user" SET deactivated_at = now() WHERE id = $1`, [other]);
    const outcome = await commitImportHandler(
      db,
      2,
      openPeriods,
    )({
      data: await lastEvent(IMPORT_COMMIT_REQUESTED, batchId),
      retryCount: 0,
    });
    expect(outcome).toBe("failed");
    expect(await getImportBatch(db, user, batchId)).toMatchObject({
      status: "validated",
      failureCode: "user_inactive",
    });
  });

  it("stops a commit when the user's role lacks a permission a row needs", async () => {
    const bytes = await importWorkbook(registerFixture("W3", 1, 1));
    const { batchId } = await startRegisterImport(db, user, storage, {
      originalName: "r.xlsx",
      bytes,
    });
    await validateImportHandler(
      db,
      storage,
      2,
    )({
      data: await lastEvent(IMPORT_REQUESTED, batchId),
      retryCount: 0,
    });
    // The built-in admin role has register.import and client writes, but no contract or fee writes.
    const admin = await createUser(drizzle(owner), { role: "admin" });
    await requestImportCommit(db, { ...user, userId: admin }, { batchId });
    const outcome = await commitImportHandler(
      db,
      2,
      openPeriods,
    )({
      data: await lastEvent(IMPORT_COMMIT_REQUESTED, batchId),
      retryCount: 0,
    });
    expect(outcome).toBe("failed");
    expect(await getImportBatch(db, user, batchId)).toMatchObject({
      status: "validated",
      failureCode: "forbidden",
    });
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM register.client WHERE external_ref LIKE 'W3-%'`,
    );
    expect(rows[0].n).toBe(0);
  });

  it("marks a dry run failed when its last retry fails, so the screen stops waiting", async () => {
    const bytes = await importWorkbook(registerFixture("W4", 1, 1));
    const { batchId } = await startRegisterImport(db, user, storage, {
      originalName: "r.xlsx",
      bytes,
    });
    const broken = { ...storage, get: () => Promise.reject(new Error("storage down")) };
    const data = await lastEvent(IMPORT_REQUESTED, batchId);
    await expect(validateImportHandler(db, broken, 2)({ data, retryCount: 0 })).rejects.toThrow();
    expect((await getImportBatch(db, user, batchId)).status).toBe("parsing");
    await expect(validateImportHandler(db, broken, 2)({ data, retryCount: 2 })).rejects.toThrow();
    expect(await getImportBatch(db, user, batchId)).toMatchObject({
      status: "failed",
      failureCode: "validate_failed",
    });
  });
});
