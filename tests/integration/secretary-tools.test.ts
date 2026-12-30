import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { seedDemoAccounting } from "../../scripts/seed/demo-accounting";
import { demoIdno } from "../../scripts/seed/demo-register";
import { seedDemoSales } from "../../scripts/seed/demo-sales";
import { vatPolicy } from "../../src/composition";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { syncCatalog } from "../../src/modules/identity";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { runTool, TOOLS } from "../../src/modules/secretary/tools";
import { Refs } from "../../src/modules/secretary/tools/refs";
import type { UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";
import { signedIn } from "./secretary-world";

/*
 * What the secretary can look up (ADR-123): each tool runs on demo data with
 * the caller's own rights, says "no access" without them, and never hands
 * the model a company number, a bank account or a phone.
 */
describeWithDb("secretary tools", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let refs: Refs;
  const now = new Date("2026-12-13T09:00:00Z");
  const idno = demoIdno(8700);

  const run = async (name: string, input: unknown = {}, actor = admin) => {
    const result = await runTool({ db, actor, locale: "ru", now, refs }, name, input);
    return { ...result, data: JSON.parse(result.content) as Record<string, never> };
  };
  const ref = (kind: "client" | "elevator" | "project") =>
    refs.recent().find((r) => r.ref.startsWith(kind[0]!))!.ref;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = await signedIn(db);
    refs = new Refs();
    const names = [
      "Vila Verde SRL",
      "Vila Alba SRL",
      "Orhideea Plus SRL",
      "Nord Construct SRL",
      "Lux Invest SRL",
    ];
    for (const [i, legalName] of names.entries()) {
      const { id: clientId } = await createClient(db, admin, {
        legalName,
        legalAddress: "str. Demo 1, Chișinău",
        idno: demoIdno(8700 + i),
        documentLocale: "ro",
      });
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: "residential",
        addressLine: `str. Ștefan cel Mare ${i + 1}`,
      });
      await createElevator(db, admin, { buildingId, entrance: "1" });
    }
    const storage = createFakeStorage();
    await seedDemoSales(db, admin, { storage, vat: vatPolicy });
    await seedDemoAccounting(db, admin, now);
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("finds a client by ear in Russian and opens their card and money", async () => {
    const found = await run("find_client", { name: "вила верде" });
    expect(found.content).toContain("Vila Verde");
    expect(found.data.verdict).toBe("one");
    const client = ref("client");
    for (const tool of ["client_card", "client_money"]) {
      const card = await run(tool, { client });
      expect(card.outcome).toBe("ok");
      expect(card.links).toMatchObject([{ kind: "client", label: "Vila Verde SRL" }]);
      expect(card.content).not.toContain(idno);
      expect(card.content).not.toMatch(/MD\d{2}[A-Z0-9]{20}/);
    }
  });

  it("asks which one when two clients sound alike", async () => {
    const found = await run("find_client", { name: "Вила" });
    expect(found.content).toContain("Vila Verde");
    expect(found.content).toContain("Vila Alba");
  });

  it("finds an elevator by its address", async () => {
    const found = await run("find_elevator", { text: "Штефан чел Маре 3" });
    expect(found.outcome).toBe("ok");
    expect(found.content).toContain("Mare 3");
  });

  it("finds a street however it is called, and says which numbers it has", async () => {
    const boulevard = await run("find_elevator", { text: "bulevardul Ștefan cel Mare 3" });
    expect(boulevard.content).toContain("Mare 3");
    const missing = await run("find_elevator", { text: "улица Штефан чел Маре 77" });
    expect(missing.data.verdict).toBe("none");
    expect(missing.content).toContain("same_street_other_numbers");
  });

  it("finds a payer who is not a client in the bank's lines", async () => {
    const accountId = newId();
    await pool.query(
      `INSERT INTO bank.bank_account (id, iban, label, created_by)
       VALUES ($1, 'MD00FT000000000000000SEC', 'Main', $2)`,
      [accountId, admin.userId],
    );
    const line = (on: string, bani: number, direction: string, name: string) =>
      pool.query(
        `INSERT INTO bank.bank_transaction (id, bank_account_id, booking_date, direction, amount_bani,
                                            counterparty_name, purpose, dedup_hash)
         VALUES ($1, $2, $3, $4, $5, $6, 'Plata pentru Orizont Sud', $7)`,
        [
          newId(),
          accountId,
          on,
          direction,
          bani,
          name,
          newId().replaceAll("-", "").padEnd(64, "0"),
        ],
      );
    await line("2026-10-05", 1_812_040, "credit", '(R)"METALICA-PRIM" S.R.L.');
    await line("2026-11-05", 200_000, "credit", "METALICA PRIM SRL");
    await line("2026-11-06", 777_700, "debit", '(R)"METALICA-PRIM" S.R.L.');

    const client = await run("find_client", { name: "Metallica Prim" });
    expect(client.data).toMatchObject({ verdict: "none" });
    expect(client.content).toContain("bank_incoming");
    const paid = await run("bank_incoming", { payer: "Металлика Прим" });
    expect(paid.data).toMatchObject({
      verdict: "one",
      payers: [
        {
          linked_to_clients: [],
          payments_not_linked_to_a_client: 2,
          sum_lei: "~20000 (=20120.40)",
          payments: { count: 2 },
        },
      ],
    });
    expect(
      (await run("bank_incoming", { payer: "Metalica Prim", month: "2026-10" })).data,
    ).toMatchObject({ payers: [{ payments: { count: 1 } }] });
    const named = await run("bank_incoming", { payer: "Оризонт Суд" });
    expect(named.data).toMatchObject({ verdict: "one", payers: [{ payments: { count: 2 } }] });
    expect(named.content).toContain("found_in");
    const technician = await signedIn(db, "technician", ["secretary.call"]);
    expect((await run("bank_incoming", { payer: "Metalica" }, technician)).outcome).toBe(
      "no_access",
    );
  });

  it("runs every tool without a failure", async () => {
    await run("find_client", { name: "вила верде" });
    await run("find_elevator", { client: ref("client") });
    const known = {
      client: () => ref("client"),
      elevator: () => ref("elevator"),
    };
    const inputs: Record<string, unknown[]> = {
      find_client: [{ name: "Orhideea" }],
      client_card: [{ client: known.client() }],
      client_money: [{ client: known.client() }],
      debtors: [{}, { only_overdue: false }],
      payments: [{ from: "2026-12-01", to: "2026-12-31" }],
      billing_month: [{}, { client: known.client() }, { month: "2026-11" }],
      bank_incoming: [{}, { kind: "review" }, { kind: "unmatched" }],
      find_elevator: [{ client: known.client() }],
      elevator_card: [{ elevator: known.elevator() }],
      service_queue: [{ what: "parts" }, { what: "ups_checks" }],
      purchases: ["open", "late", "received", "savings"].map((what) => ({ what })),
      sales: ["deals", "offers_to_approve", "contracts"].map((what) => ({ what })),
      tenders: [{}],
      roster: ["my_day", "maintenance", "installation"].map((team) => ({ team })),
      tasks: ["mine", "given", "all", "calendar"].map((what) => ({ what })),
      help: [{ question: "создать клиента" }],
      company_register: [{ name: "vila" }],
      note_unanswered: [{}],
    };
    const failures: string[] = [];
    for (const { name } of TOOLS) {
      // The demo has no project here, and no mailbox is connected.
      if (name === "project_card" || name === "my_mail") continue;
      for (const input of inputs[name] ?? [{}]) {
        const result = await run(name, input);
        if (result.outcome !== "ok" || result.data.error) {
          failures.push(
            `${name} ${JSON.stringify(input)}: ${result.content} ${String(result.error)}`,
          );
        }
        // A phone answer needs a few rows; more only costs money and time.
        expect(result.content.length, name).toBeLessThan(15_000);
      }
    }
    expect(failures).toEqual([]);
  });

  it("opens nothing without the caller's right", async () => {
    const guest = await signedIn(db, "technician", ["secretary.call", "help.read"]);
    const open: string[] = [];
    for (const { name } of TOOLS) {
      const inputs: Record<string, unknown> = {
        find_client: { name: "Vila" },
        client_card: { client: ref("client") },
        client_money: { client: ref("client") },
        find_elevator: { client: ref("client") },
        elevator_card: { elevator: ref("elevator") },
        payments: { from: "2026-12-01", to: "2026-12-31" },
        service_queue: { what: "parts" },
        project_card: { project: "p1" },
        sales: { what: "deals" },
        roster: { team: "maintenance" },
        help: { question: "клиент" },
        company_register: { name: "vila" },
        note_unanswered: {},
      };
      const result = await run(name, inputs[name] ?? {}, guest);
      if (result.outcome === "ok" && !result.data.error) open.push(name);
    }
    // Colleagues' names and roles are open to all staff, as in the pickers.
    expect(open.sort()).toEqual(["help", "note_unanswered", "staff"]);
  });

  it("answers a made-up name, input or tool with a plain error", async () => {
    expect((await run("client_card", { client: "c999" })).content).toMatch(/error|look/i);
    expect((await run("payments", { from: "yesterday" })).outcome).toBe("error");
    expect((await run("payroll")).content).toContain("No such tool");
  });
});
