import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { WebSocket } from "ws";

import {
  addDemoPrinter,
  addPrinter,
  getPrintJob,
  listPrinters,
  listPrintJobs,
  testPrint,
  updatePrinter,
} from "../../src/modules/printing";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createLogger } from "../../src/platform/logger";
import { startDemoPrinter } from "../../src/worker/print-gateway/demo-printer";
import { type PrintGateway, startPrintGateway } from "../../src/worker/print-gateway/gateway";
import { WEBLINK_PROTOCOL } from "../../src/worker/print-gateway/protocol";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * The print gateway over loopback (ADR-072, acceptance criterion 3): logins,
 * the Weblink channels, jobs reaching the printer once, failures with a
 * bell, the newest connection winning, and the demo printer.
 */
describeWithDb("Print gateway", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let gateway: PrintGateway;
  const log = createLogger({ level: "fatal" });
  const demoKey = "d".repeat(40);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 8 });
    db = drizzle(pool);
    const userId = await createUser(db, { role: "admin" });
    admin = {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    gateway = await startPrintGateway({
      db,
      port: 0,
      host: "127.0.0.1",
      log,
      ipHeader: "x-real-ip",
      demoKey,
      tickMs: 100,
      helloMs: 200,
      statusTimeoutMs: 1_500,
      statusEveryMs: 300,
    });
  });

  afterAll(async () => {
    await gateway?.close();
    await pool?.end();
    await database?.drop();
  });

  const url = () => `ws://127.0.0.1:${gateway.port}/weblink`;
  const basic = (serial: string, secret: string) =>
    `Basic ${Buffer.from(`${serial}:${secret}`).toString("base64")}`;

  async function until<T>(
    check: () => Promise<T | undefined | false> | T | undefined | false,
    ms = 8_000,
  ) {
    const end = Date.now() + ms;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  /** Opens a socket and returns the HTTP status it was refused with, or "open". */
  function attempt(
    headers: Record<string, string>,
    protocol = WEBLINK_PROTOCOL,
    path = "/weblink",
  ) {
    return new Promise<number | "open">((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${gateway.port}${path}`, protocol, { headers });
      ws.on("unexpected-response", (_req, res) => {
        resolve(res.statusCode ?? 0);
        if (res.statusCode === 401) expect(res.headers["www-authenticate"]).toMatch(/^Basic /);
      });
      ws.on("open", () => {
        resolve("open");
        ws.close();
      });
      ws.on("error", () => undefined);
    });
  }

  it("challenges a login without credentials and refuses wrong ones", async () => {
    const serial = "52J000000001";
    const { secret } = await addPrinter(db, admin, { name: "Office", serial });
    expect(await attempt({})).toBe(401);
    expect(await attempt({ Authorization: basic(serial, `${secret}!`) })).toBe(401);
    expect(await attempt({ Authorization: basic("NOBODY01", secret) })).toBe(401);
    expect(await attempt({ Authorization: basic(serial, secret) }, "chat")).toBe(400);
    expect(
      await attempt({ Authorization: basic(serial, secret) }, WEBLINK_PROTOCOL, "/other"),
    ).toBe(404);
    expect(await attempt({ Authorization: basic(serial, secret) })).toBe("open");
  });

  it("prints a job on a Zebra once, keeps the newest connection, and closes oversized frames", async () => {
    const serial = "52J000000002";
    const { id, secret } = await addPrinter(db, admin, { name: "Zebra", serial });
    const answers: string[] = [];
    const first = startDemoPrinter({
      url: url(),
      serial,
      secret,
      state: async () => "ready",
      log,
      msPerLabel: 10,
    });
    await until(() => gateway.connected().includes(id));
    const second = startDemoPrinter({
      url: url(),
      serial,
      secret,
      state: async () => {
        answers.push("asked");
        return "ready";
      },
      log,
      msPerLabel: 10,
    });
    await until(() => first.stopped);
    await until(() => gateway.connected().includes(id) && !second.stopped);

    const { jobId } = await testPrint(db, admin, { printerId: id });
    await until(async () => (await getPrintJob(db, admin, jobId)).status === "done");
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM platform.outbox WHERE aggregate_id = ${jobId}`);
    expect(rows[0]!.n).toBe(1);
    expect(answers.length).toBeGreaterThan(0);
    await until(
      async () => (await listPrinters(db, admin)).find((p) => p.id === id)?.status === "online",
    );

    // A frame over 64 KB from the printer closes its connection.
    const big = new WebSocket(url(), WEBLINK_PROTOCOL, {
      headers: { Authorization: basic(serial, secret) },
    });
    const code = await new Promise<number>((resolve) => {
      big.on("open", () => big.send(Buffer.alloc(70 * 1024)));
      big.on("close", (c) => resolve(c));
      big.on("error", () => undefined);
    });
    expect(code).toBe(1009);
    second.stop();
    await until(
      async () => (await listPrinters(db, admin)).find((p) => p.id === id)?.status === "offline",
    );
  });

  it("cuts off a printer disabled while connected", async () => {
    const serial = "52J000000003";
    const { id, secret } = await addPrinter(db, admin, { name: "Revoked", serial });
    const printer = startDemoPrinter({
      url: url(),
      serial,
      secret,
      state: async () => "ready",
      log,
    });
    await until(() => gateway.connected().includes(id));
    await updatePrinter(db, admin, { id, enabled: false });
    await until(() => printer.stopped);
    expect(gateway.connected()).not.toContain(id);
  });

  it("opens the raw channel again after an unanswered status, leaving the job to the lease", async () => {
    const serial = "52J000000004";
    const { id, secret } = await addPrinter(db, admin, { name: "Silent", serial });
    let answering = false;
    const printer = startDemoPrinter({
      url: url(),
      serial,
      secret,
      state: async () => (answering ? "ready" : null),
      log,
      msPerLabel: 10,
    });
    await until(() => gateway.connected().includes(id));
    const { jobId } = await testPrint(db, admin, { printerId: id });
    await until(async () => (await getPrintJob(db, admin, jobId)).status === "sending");
    await until(() => !gateway.connected().includes(id), 6_000);
    expect(printer.stopped).toBe(false);
    answering = true;
    await until(() => gateway.connected().includes(id), 6_000);
    // Never resent and not guessed: it stays `sending` until the lease ends it `unknown`.
    expect(await getPrintJob(db, admin, jobId)).toMatchObject({ status: "sending" });
    printer.stop();
  });

  it("runs the demo printer: prints with a picture, fails with paper out, goes offline", async () => {
    const { id } = await addDemoPrinter(db, admin, { name: "Demo ZD421t" }, { demoKey });
    await until(() => gateway.connected().includes(id));
    const ok = await testPrint(db, admin, { printerId: id });
    await until(async () => (await getPrintJob(db, admin, ok.jobId)).status === "done");
    const [job] = await listPrintJobs(db, admin, { printerId: id });
    expect(job!.preview![0]!.texts.some((t) => t.text === "lift.md")).toBe(true);
    // The page that sent it gets the same picture back once the job is done.
    const followed = await getPrintJob(db, admin, ok.jobId);
    expect(followed.preview![0]!.texts.some((t) => t.text === "lift.md")).toBe(true);

    await updatePrinter(db, admin, { id, demoState: "paper_out" });
    const failed = await testPrint(db, admin, { printerId: id });
    await until(async () => (await getPrintJob(db, admin, failed.jobId)).status === "failed");
    expect(await getPrintJob(db, admin, failed.jobId)).toMatchObject({ errorCode: "paper_out" });
    await until(
      async () => (await listPrinters(db, admin)).find((p) => p.id === id)?.status === "error",
    );

    await updatePrinter(db, admin, { id, demoState: "offline" });
    await until(() => !gateway.connected().includes(id));
    await until(
      async () => (await listPrinters(db, admin)).find((p) => p.id === id)?.status === "offline",
    );
    await updatePrinter(db, admin, { id, demoState: "ready" });
    await until(() => gateway.connected().includes(id));
  });
});
