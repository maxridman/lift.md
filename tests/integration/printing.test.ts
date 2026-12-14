import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addDemoPrinter,
  addPrinter,
  authenticatePrinter,
  cancelPrintJob,
  claimPrintJob,
  finishPrintJob,
  getPrintJob,
  listDemoPrinters,
  listPrinters,
  listPrintJobs,
  purgePrintPayloads,
  releasePrintJob,
  rotatePrinterSecret,
  staleLogins,
  sweepPrintJobs,
  testPrint,
  updatePrinter,
} from "../../src/modules/printing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  markQrJobPrinted,
  printQrLabels,
  rotateQrTag,
} from "../../src/modules/register";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { claimJob } from "../../src/modules/printing/db/printing";
import { newId } from "../../src/platform/ids";
import { openPeriods } from "../factories/billing";
import { createUser } from "../factories/identity";
import { testIdno } from "../factories/register-import";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Sticker printing on a Zebra (ADR-072), against real Postgres: printer
 * admin and secrets, sending stickers, the gateway's claim and finish, the
 * lease, marking tags printed only when done, and the demo printer.
 */
describeWithDb("Printing", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let sender: UserActor;
  let other: UserActor;
  let technician: UserActor;
  const gateway = systemActor(
    "worker:print-gateway",
    ["printing.printers.manage", "register.qr.manage"],
    { requestId: newId() },
  );
  const settings = { origin: "https://qr.lift.md", phone: null, entranceLabel: "Scara" };
  const demoKey = "k".repeat(40);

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
    sender = actor(await createUser(db, { role: "admin" }), [
      "register.read",
      "register.qr.manage",
    ]);
    other = actor(await createUser(db, { role: "admin" }), ["register.read", "register.qr.manage"]);
    technician = actor(await createUser(db, { role: "technician" }), ["register.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  let serialNo = 0;
  const serial = () => `52J${String(++serialNo).padStart(9, "0")}`;

  async function elevator(entrance = "1") {
    const { id: clientId } = await createClient(db, admin, {
      legalName: "Asociația Print",
      legalAddress: "str. Dacia 2, Chișinău",
      idno: testIdno(),
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Dacia 2",
    });
    const { id: elevatorId } = await createElevator(db, admin, { buildingId, entrance });
    const { id: contractId } = await createContract(db, admin, {
      clientId,
      number: `PR-${newId().slice(-8)}`,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    await attachElevatorToContract(
      db,
      admin,
      { contractId, elevatorId, coverageFrom: "2026-01-01" },
      openPeriods,
    );
    return elevatorId;
  }

  async function tag(elevatorId: string) {
    const { rows } = await db.execute<{ id: string; printed_at: Date | null }>(sql`
      SELECT id, printed_at FROM register.elevator_qr_tag
       WHERE elevator_id = ${elevatorId} AND revoked_at IS NULL`);
    return rows[0]!;
  }

  async function doneEvent(jobId: string) {
    const { rows } = await db.execute<{ event_id: string; payload: unknown }>(sql`
      SELECT event_id, payload FROM platform.outbox
       WHERE event_type = 'printing.job.done.v1' AND aggregate_id = ${jobId}`);
    return rows;
  }

  async function bell(userId: string) {
    const { rows } = await db.execute<{ data: { reason: string } }>(sql`
      SELECT data FROM notifications.notification
       WHERE user_id = ${userId} AND template = 'printing.job.failed' ORDER BY created_at`);
    return rows.map((r) => r.data.reason);
  }

  it("lets only printer admins add a printer; the secret is shown once and stored hashed", async () => {
    const s = serial();
    await expect(addPrinter(db, sender, { name: "Office", serial: s })).rejects.toMatchObject({
      code: "forbidden",
    });
    const { id, secret } = await addPrinter(db, admin, { name: "Office", serial: s.toLowerCase() });
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { rows } = await db.execute<{ serial: string; secret_hash: string }>(sql`
      SELECT serial, secret_hash FROM printing.printer WHERE id = ${id}`);
    expect(rows[0]!.serial).toBe(s);
    expect(rows[0]!.secret_hash).not.toContain(secret);
    expect(rows[0]!.secret_hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(addPrinter(db, admin, { name: "Again", serial: s })).rejects.toMatchObject({
      code: "printer_serial_taken",
    });
    const { rows: audit } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${id}`);
    expect(audit.map((a) => a.action)).toEqual(["printing.printer.create"]);
    expect((await listPrinters(db, sender)).some((p) => p.id === id)).toBe(true);
    await expect(listPrinters(db, technician)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("logs a printer in only with its current secret while enabled", async () => {
    const s = serial();
    const { id, secret } = await addPrinter(db, admin, { name: "Login", serial: s });
    expect(await authenticatePrinter(db, gateway, { serial: s, secret })).toMatchObject({
      id,
      kind: "zebra",
    });
    expect(await authenticatePrinter(db, gateway, { serial: s, secret: `${secret}x` })).toBeNull();
    expect(await authenticatePrinter(db, gateway, { serial: "UNKNOWN1", secret })).toBeNull();
    const { secret: fresh } = await rotatePrinterSecret(db, admin, { id });
    expect(await authenticatePrinter(db, gateway, { serial: s, secret })).toBeNull();
    expect(await authenticatePrinter(db, gateway, { serial: s, secret: fresh })).not.toBeNull();
    await updatePrinter(db, admin, { id, enabled: false });
    expect(await authenticatePrinter(db, gateway, { serial: s, secret: fresh })).toBeNull();
    await expect(
      authenticatePrinter(db, sender, { serial: s, secret: fresh }),
    ).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("sends stickers as one job and marks them printed only when the printer is done", async () => {
    const { id: printerId } = await addPrinter(db, admin, { name: "Stickers", serial: serial() });
    const one = await elevator("1");
    const two = await elevator("2");
    await expect(
      printQrLabels(db, technician, { printerId, filter: { elevatorIds: [one] } }, settings),
    ).rejects.toMatchObject({ code: "forbidden" });
    const { jobId, count } = await printQrLabels(
      db,
      sender,
      { printerId, filter: { elevatorIds: [one, two] } },
      settings,
    );
    expect(count).toBe(2);
    expect((await tag(one)).printed_at).toBeNull();
    expect(await getPrintJob(db, sender, jobId)).toMatchObject({
      status: "queued",
      labelCount: 2,
      preview: null,
    });
    await expect(getPrintJob(db, other, jobId)).rejects.toMatchObject({ code: "not_found" });

    // Not this gateway's printer: nothing to take.
    expect(await claimPrintJob(db, gateway, [newId()])).toBeNull();
    const claimed = await claimPrintJob(db, gateway, [printerId]);
    expect(claimed).toMatchObject({ id: jobId, printerId });
    expect(claimed!.payload).toContain("^BQN,2,7^FDMA,https://qr.lift.md/e/");

    // Two's sticker is replaced while the job prints: it must stay unprinted.
    const replaced = await tag(two);
    await rotateQrTag(db, admin, { elevatorId: two, tagId: replaced.id, reason: "lost sticker" });

    expect(await finishPrintJob(db, gateway, { jobId, outcome: { ok: true } })).toBe(true);
    expect(await finishPrintJob(db, gateway, { jobId, outcome: { ok: true } })).toBe(false);
    const [event, ...more] = await doneEvent(jobId);
    expect(more).toEqual([]);
    const consumer = systemActor("worker:register.qr.mark-printed", ["register.qr.manage"], {
      requestId: event!.event_id,
      onBehalfOf: sender.userId,
    });
    const job = { eventId: event!.event_id, payload: event!.payload };
    // Done: the sender sees pictures of the stickers, one per label.
    const done = await getPrintJob(db, sender, jobId);
    expect(done.preview).toHaveLength(2);
    expect(done.preview![0]!.qrs).toHaveLength(1);
    expect(await markQrJobPrinted(db, consumer, job)).toBe("marked");
    expect(await markQrJobPrinted(db, consumer, job)).toBe("duplicate");
    expect((await tag(one)).printed_at).not.toBeNull();
    expect((await tag(two)).printed_at).toBeNull();
    const { rows } = await db.execute<{ printed_at: Date | null }>(sql`
      SELECT printed_at FROM register.elevator_qr_tag WHERE id = ${replaced.id}`);
    expect(rows[0]!.printed_at).toBeNull();
  });

  it("sends one job at a time per printer, and never the same job twice", async () => {
    const { id: printerId } = await addPrinter(db, admin, { name: "Queue", serial: serial() });
    const lift = await elevator();
    const first = await printQrLabels(
      db,
      sender,
      { printerId, filter: { elevatorIds: [lift] } },
      settings,
    );
    const second = await printQrLabels(
      db,
      sender,
      { printerId, filter: { elevatorIds: [lift] } },
      settings,
    );
    const claims = await Promise.all([
      claimPrintJob(db, gateway, [printerId]),
      claimPrintJob(db, gateway, [printerId]),
    ]);
    expect(claims.filter(Boolean).map((c) => c!.id)).toEqual([first.jobId]);
    await finishPrintJob(db, gateway, {
      jobId: first.jobId,
      outcome: { ok: false, error: "paper_out" },
    });
    expect(await bell(sender.userId)).toContain("paper_out");
    expect(await getPrintJob(db, sender, first.jobId)).toMatchObject({
      status: "failed",
      errorCode: "paper_out",
    });
    expect((await claimPrintJob(db, gateway, [printerId]))!.id).toBe(second.jobId);
  });

  it("keeps one job on its way per printer even when two gateways claim at once", async () => {
    const { id: printerId } = await addPrinter(db, admin, { name: "Race", serial: serial() });
    const lift = await elevator();
    const send = () =>
      printQrLabels(db, sender, { printerId, filter: { elevatorIds: [lift] } }, settings);
    const first = await send();
    const second = await send();

    // Gateway 1 claims inside a transaction it has not committed yet.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const held = await claimJob(drizzle(client), [printerId], new Date());
      expect(held?.id).toBe(first.jobId);
      // Gateway 2 skips the locked job and tries the next; the unique index makes it wait, then lose.
      const racing = claimPrintJob(db, gateway, [printerId]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await client.query("COMMIT");
      expect(await racing).toBeNull();
    } finally {
      client.release();
    }
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM printing.print_job WHERE printer_id = ${printerId} AND status = 'sending'`);
    expect(rows.map((r) => r.id)).toEqual([first.jobId]);

    // A claimed job that never reached the printer goes back to the queue, once.
    expect(await releasePrintJob(db, gateway, { jobId: first.jobId })).toBe(true);
    expect(await releasePrintJob(db, gateway, { jobId: first.jobId })).toBe(false);
    expect(await getPrintJob(db, sender, first.jobId)).toMatchObject({ status: "queued" });

    // A disabled printer gets nothing, even jobs queued before it was disabled.
    await updatePrinter(db, admin, { id: printerId, enabled: false });
    expect(await claimPrintJob(db, gateway, [printerId])).toBeNull();
    await updatePrinter(db, admin, { id: printerId, enabled: true });
    expect((await claimPrintJob(db, gateway, [printerId]))?.id).toBe(first.jobId);
    expect(second.jobId).not.toBe(first.jobId);
  });

  it("finds live logins that were disabled or given a new secret", async () => {
    const one = await addPrinter(db, admin, { name: "Login one", serial: serial() });
    const two = await addPrinter(db, admin, { name: "Login two", serial: serial() });
    const three = await addPrinter(db, admin, { name: "Login three", serial: serial() });
    const login = async (p: { id: string; serial: string; secret: string }) => {
      const found = await authenticatePrinter(db, gateway, { serial: p.serial, secret: p.secret });
      return { printerId: p.id, stamp: found!.stamp };
    };
    const logins = [await login(one), await login(two), await login(three)];
    expect(await staleLogins(db, gateway, logins)).toEqual([]);
    await updatePrinter(db, admin, { id: one.id, enabled: false });
    await rotatePrinterSecret(db, admin, { id: two.id });
    expect((await staleLogins(db, gateway, logins)).sort()).toEqual([one.id, two.id].sort());
    expect(await staleLogins(db, gateway, [{ printerId: newId(), stamp: "x" }])).toHaveLength(1);
    // DEMO- serials belong to the demo printer; a sender doesn't see logins.
    await expect(addPrinter(db, admin, { name: "Squat", serial: "DEMO-ZD421T" })).rejects.toThrow();
    const seen = (await listPrinters(db, sender)).find((p) => p.id === three.id);
    expect(seen).toMatchObject({ serial: null });
  });

  it("ends a lost job as unknown and a job whose printer never came as offline", async () => {
    const { id: printerId } = await addPrinter(db, admin, { name: "Lease", serial: serial() });
    const lift = await elevator();
    const lost = await printQrLabels(
      db,
      other,
      { printerId, filter: { elevatorIds: [lift] } },
      settings,
    );
    await claimPrintJob(db, gateway, [printerId]);
    const waiting = await printQrLabels(
      db,
      other,
      { printerId, filter: { elevatorIds: [lift] } },
      settings,
    );
    const later = { now: () => new Date(Date.now() + 120_000) };
    const swept = await sweepPrintJobs(db, gateway, later);
    expect(swept.unknown).toBeGreaterThanOrEqual(1);
    expect(await getPrintJob(db, other, lost.jobId)).toMatchObject({ status: "unknown" });
    expect(await getPrintJob(db, other, waiting.jobId)).toMatchObject({
      status: "failed",
      errorCode: "offline",
    });
    expect(await bell(other.userId)).toEqual(expect.arrayContaining(["unknown", "offline"]));
    // The lease ran out first: a late answer changes nothing.
    expect(await finishPrintJob(db, gateway, { jobId: lost.jobId, outcome: { ok: true } })).toBe(
      false,
    );
    expect(await doneEvent(lost.jobId)).toEqual([]);
  });

  it("cancels only jobs that haven't left, and refuses disabled printers", async () => {
    const { id: printerId } = await addPrinter(db, admin, { name: "Cancel", serial: serial() });
    const lift = await elevator();
    const { jobId } = await printQrLabels(
      db,
      sender,
      { printerId, filter: { elevatorIds: [lift] } },
      settings,
    );
    await expect(cancelPrintJob(db, other, { id: jobId })).rejects.toMatchObject({
      code: "not_found",
    });
    await cancelPrintJob(db, sender, { id: jobId });
    await expect(cancelPrintJob(db, sender, { id: jobId })).rejects.toMatchObject({
      code: "print_job_started",
    });
    await updatePrinter(db, admin, { id: printerId, enabled: false });
    await expect(
      printQrLabels(db, sender, { printerId, filter: { elevatorIds: [lift] } }, settings),
    ).rejects.toMatchObject({ code: "printer_disabled" });
    expect((await listPrinters(db, sender)).some((p) => p.id === printerId)).toBe(false);
  });

  it("runs a demo printer whose login is derived, and shows what it printed", async () => {
    const { id } = await addDemoPrinter(db, admin, { name: "Demo ZD421t" }, { demoKey });
    await expect(addDemoPrinter(db, admin, { name: "Two" }, { demoKey })).rejects.toMatchObject({
      code: "printer_serial_taken",
    });
    const [demo] = await listDemoPrinters(db, gateway, { demoKey });
    expect(demo).toMatchObject({ id, serial: "DEMO-ZD421T", state: "ready" });
    expect(await authenticatePrinter(db, gateway, demo!)).toMatchObject({ id, kind: "demo" });
    await updatePrinter(db, admin, { id, demoState: "paper_out" });
    expect((await listDemoPrinters(db, gateway, { demoKey }))[0]!.state).toBe("paper_out");

    const { jobId } = await testPrint(db, admin, { printerId: id });
    await claimPrintJob(db, gateway, [id]);
    await finishPrintJob(db, gateway, { jobId, outcome: { ok: true } });
    const [job] = await listPrintJobs(db, admin, { printerId: id });
    expect(job!.preview![0]!.texts.map((t) => t.text)).toContain("Test print");
    await expect(listPrintJobs(db, sender)).rejects.toMatchObject({ code: "forbidden" });
    // A test print rings nobody's bell and marks no sticker.
    expect(await bell(admin.userId)).toEqual([]);
  });

  it("clears old ZPL but keeps the job, and the app can't delete printing rows", async () => {
    const cleared = await purgePrintPayloads(db, gateway, {
      now: () => new Date(Date.now() + 31 * 86_400_000),
    });
    expect(cleared).toBeGreaterThan(0);
    const { rows } = await db.execute<{ ok: boolean }>(sql`
      SELECT has_table_privilege('lift_app', 'printing.print_job', 'DELETE')
          OR has_table_privilege('lift_app', 'printing.printer', 'DELETE') AS ok`);
    expect(rows[0]!.ok).toBe(false);
  });
});
