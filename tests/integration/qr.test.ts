import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakePdfRenderer } from "../../src/integrations/gotenberg/fake";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  getElevatorQr,
  issueQrTags,
  renderQrLabels,
  renderQrLabelsZpl,
  resolveQrToken,
  rotateQrTag,
} from "../../src/modules/register";
import { recordQrScan } from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { openPeriods } from "../factories/billing";
import { testIdno } from "../factories/register-import";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 11 (plan row 11): QR stickers. Token format and uniqueness, one
 * live tag per elevator, atomic rotation where two at once conflict, revoked
 * tokens resolve to "replaced", 403 without register.read, printed_at set
 * only on printed tags.
 */
describeWithDb("QR stickers", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let technician: UserActor;
  let nobody: UserActor;
  const settings = {
    origin: "https://qr.lift.md",
    phone: "+373 22 000 000",
    entranceLabel: "Scara",
  };

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "admin" }), PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), ["register.read"]);
    nobody = actor(await createUser(db, { role: "technician" }), []);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function elevatorUnderContract(entrance = "scara 1") {
    const { id: clientId } = await createClient(db, admin, {
      legalName: "Asociația QR",
      legalAddress: "str. Dacia 1, Chișinău",
      idno: testIdno(),
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Dacia 1",
    });
    const { id: elevatorId } = await createElevator(db, admin, { buildingId, entrance });
    const { id: contractId } = await createContract(db, admin, {
      clientId,
      number: `QR-${newId().slice(-8)}`,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    await attachElevatorToContract(
      db,
      admin,
      {
        contractId,
        elevatorId,
        coverageFrom: "2026-01-01",
      },
      openPeriods,
    );
    return { elevatorId, buildingId };
  }

  async function tags(elevatorId: string) {
    const { rows } = await db.execute<{
      id: string;
      token: string;
      revoked_at: Date | null;
      printed_at: Date | null;
    }>(sql`SELECT id, token, revoked_at, printed_at FROM register.elevator_qr_tag
            WHERE elevator_id = ${elevatorId} ORDER BY issued_at, id`);
    return rows;
  }

  it("issues a 16-character base32 token when an elevator is created", async () => {
    const { elevatorId } = await elevatorUnderContract();
    const [tag, ...rest] = await tags(elevatorId);
    expect(rest).toEqual([]);
    expect(tag!.token).toMatch(/^[a-z2-7]{16}$/);
    expect(await resolveQrToken(db, technician, tag!.token)).toEqual({
      kind: "live",
      elevatorId,
      tagId: tag!.id,
    });
    const qr = await getElevatorQr(db, admin, elevatorId, settings.origin);
    expect(qr!.url).toBe(`https://qr.lift.md/e/${tag!.token}`);
    expect((await getElevatorQr(db, technician, elevatorId, settings.origin))!.url).toBeNull();
  });

  it("issues tags in bulk only for serviced elevators that have none", async () => {
    const { elevatorId } = await elevatorUnderContract();
    // Leave the elevator without a live tag, as if it predates stickers.
    await db.execute(sql`UPDATE register.elevator_qr_tag
      SET revoked_at = now(), revoked_reason = 'test', revoked_by = ${admin.userId}
      WHERE elevator_id = ${elevatorId}`);
    expect(await issueQrTags(db, admin)).toEqual({ issued: 1 });
    expect((await tags(elevatorId)).filter((t) => t.revoked_at === null)).toHaveLength(1);
    expect(await issueQrTags(db, admin)).toEqual({ issued: 0 });
    await expect(issueQrTags(db, technician)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("keeps one live tag per elevator in the database", async () => {
    const { elevatorId } = await elevatorUnderContract();
    await expect(
      db.execute(sql`INSERT INTO register.elevator_qr_tag (id, elevator_id, token, issued_by)
                     VALUES (${newId()}, ${elevatorId}, 'abcdefghijklmnop', ${admin.userId})`),
    ).rejects.toThrow();
  });

  it("rotates atomically: the old sticker shows replaced, two rotations at once conflict", async () => {
    const { elevatorId } = await elevatorUnderContract();
    const [old] = await tags(elevatorId);
    const results = await Promise.allSettled([
      rotateQrTag(db, admin, { elevatorId, tagId: old!.id, reason: "sticker damaged" }),
      rotateQrTag(db, admin, { elevatorId, tagId: old!.id, reason: "sticker damaged" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "qr_tag_changed" });
    const all = await tags(elevatorId);
    expect(all).toHaveLength(2);
    expect(all.filter((t) => t.revoked_at === null)).toHaveLength(1);
    expect(await resolveQrToken(db, technician, old!.token)).toEqual({ kind: "revoked" });
    const { rows } = await db.execute<{ reason: string }>(sql`
      SELECT reason FROM audit.audit_log
       WHERE action = 'register.qr.revoke' AND entity_id = ${elevatorId}`);
    expect(rows).toEqual([{ reason: "sticker damaged" }]);
  });

  it("refuses unknown and malformed tokens, and anyone without register.read", async () => {
    await expect(resolveQrToken(db, technician, "zzzzzzzzzzzzzzzz")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(resolveQrToken(db, technician, "../../etc")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(resolveQrToken(db, nobody, "zzzzzzzzzzzzzzzz")).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("logs a scan, and the log is append-only for the app", async () => {
    const { elevatorId } = await elevatorUnderContract();
    const [tag] = await tags(elevatorId);
    await recordQrScan(db, technician, { elevatorId, tagId: tag!.id, userAgent: "Mozilla/5.0" });
    const { rows } = await db.execute<{ user_id: string }>(sql`
      SELECT user_id FROM servicing.qr_scan WHERE elevator_id = ${elevatorId}`);
    expect(rows).toEqual([{ user_id: technician.userId }]);
    await expect(
      recordQrScan(db, nobody, { elevatorId, tagId: tag!.id, userAgent: null }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const { rows: grants } = await db.execute<{ ok: boolean }>(sql`
      SELECT has_table_privilege('lift_app', 'servicing.qr_scan', 'UPDATE')
          OR has_table_privilege('lift_app', 'servicing.qr_scan', 'DELETE')
          OR has_table_privilege('lift_app', 'servicing.qr_scan', 'TRUNCATE') AS ok`);
    expect(grants[0]!.ok).toBe(false);
  });

  it("prints a label sheet and marks only the printed tags", async () => {
    const one = await elevatorUnderContract("scara 1");
    const two = await elevatorUnderContract("scara 2");
    const renderer = createFakePdfRenderer();
    const { pdf, count } = await renderQrLabels(
      db,
      admin,
      renderer,
      { elevatorIds: [one.elevatorId] },
      settings,
    );
    expect(count).toBe(1);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(renderer.rendered[0]).toContain("<svg");
    expect(renderer.rendered[0]).toContain("+373 22 000 000");
    expect((await tags(one.elevatorId))[0]!.printed_at).not.toBeNull();
    expect((await tags(two.elevatorId))[0]!.printed_at).toBeNull();

    // A failed render marks nothing.
    renderer.failNext();
    await expect(
      renderQrLabels(db, admin, renderer, { elevatorIds: [two.elevatorId] }, settings),
    ).rejects.toThrow();
    expect((await tags(two.elevatorId))[0]!.printed_at).toBeNull();
    await expect(
      renderQrLabels(db, technician, renderer, { unprinted: true }, settings),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("downloads the same stickers as ZPL for a Zebra printer and marks them printed", async () => {
    const one = await elevatorUnderContract("scara 4");
    const [tag] = await tags(one.elevatorId);
    const { zpl, count } = await renderQrLabelsZpl(
      db,
      admin,
      { elevatorIds: [one.elevatorId] },
      settings,
    );
    expect(count).toBe(1);
    expect(zpl).toContain(`^FDMA,https://qr.lift.md/e/${tag!.token}^FS`);
    expect(zpl).toContain("^FDScara scara 4^FS");
    expect(zpl).toContain("lift.md · +373 22 000 000");
    expect((await tags(one.elevatorId))[0]!.printed_at).not.toBeNull();
    const { rows } = await db.execute<{ after: { format: string } }>(sql`
      SELECT after FROM audit.audit_log
       WHERE action = 'register.qr.print' AND after->'tagIds' ? ${tag!.id}`);
    expect(rows.map((r) => r.after.format)).toEqual(["zpl"]);
    await expect(
      renderQrLabelsZpl(db, technician, { unprinted: true }, settings),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
