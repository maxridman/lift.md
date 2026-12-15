import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addReceivable,
  approveStatements,
  decideDeferral,
  generatePeriod,
  isLockedFrom,
  listDeferrals,
  listOpenItems,
  listReceivables,
  listReceivableTypes,
  requestDeferral,
  saveCompanyProfile,
  voidReceivable,
} from "../../src/modules/billing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * CRM revision 2 PR H (ADR-085): due date deferrals move an item's
 * effective due date once approved, and debts are split by department.
 */
describeWithDb("billing due date deferrals and departments", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let manager: UserActor;
  let reader: UserActor;
  const t0 = new Date("2026-12-02T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now: () => t0 };

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  const randomIdno = () =>
    `10${Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("")}`;

  async function newClient() {
    const { id } = await createClient(db, accountant, {
      legalName: `Client ${newId().slice(-8)} SRL`,
      legalAddress: "str. Ismail 5, Chișinău",
      idno: randomIdno(),
      documentLocale: "ro",
    });
    return id;
  }

  /** A residential client billed 1 000 lei a month from `month`, with `month` approved. */
  async function billedClient(month: string) {
    const clientId = await newClient();
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: `${month}-01`,
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
    const { id: unitId } = await attachElevatorToContract(
      db,
      accountant,
      { contractId, elevatorId, coverageFrom: `${month}-01` },
      deps,
    );
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unitId, fromMonth: month, monthlyFeeBani: 100_000 },
      deps,
    );
    await generatePeriod(db, accountant, { month }, deps);
    await approveStatements(db, accountant, { month }, deps);
    return clientId;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    accountant = actor(
      await createUser(db, { role: "accounting" }),
      "accounting",
      PERMISSION_CODES,
    );
    manager = actor(await createUser(db, { role: "management" }), "management", [
      "billing.read",
      "billing.deferral.write",
    ]);
    reader = actor(await createUser(db, { role: "servicing" }), "servicing", [
      "billing.receivables.read",
    ]);
    await saveCompanyProfile(
      db,
      accountant,
      {
        legalName: "SRL „Test Lift”",
        idno: "1003600000001",
        vatCode: "0300001",
        officeAddress: "mun. Chișinău, str. Test 1",
        legalAddress: "mun. Chișinău, str. Test 2",
        phone: "022 00-00-00",
        email: "office@example.test",
        website: "example.test",
        signerName: "Test S.",
      },
      deps,
    );
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("moves the due date only once approved, keeps the history, and is audited", async () => {
    const clientId = await billedClient("2026-09");
    const [item] = (await listOpenItems(db, accountant, { clientId }, deps)).items;
    expect(item).toMatchObject({ kind: "statement", department: "servicing", overdue: true });
    const due = item!.dueDate!;
    expect(item!.originalDue).toBe(due);

    await expect(
      requestDeferral(
        db,
        reader,
        { kind: "statement", id: item!.id, toDue: "2027-01-15", reason: "x" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      requestDeferral(
        db,
        manager,
        { kind: "statement", id: item!.id, toDue: due, reason: "Cerere" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "due_not_later" });

    const { id } = await requestDeferral(
      db,
      manager,
      { kind: "statement", id: item!.id, toDue: "2027-01-15", reason: "Clientul cere amânare" },
      deps,
    );
    await expect(
      requestDeferral(
        db,
        manager,
        { kind: "statement", id: item!.id, toDue: "2027-02-15", reason: "Încă o dată" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "deferral_pending" });

    // Requested: nothing moves yet.
    const pending = (await listOpenItems(db, accountant, { clientId }, deps)).items[0]!;
    expect(pending).toMatchObject({ dueDate: due, overdue: true });

    await expect(
      decideDeferral(db, manager, { id, version: 1, decision: "approved" }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      decideDeferral(db, accountant, { id, version: 2, decision: "approved" }, deps),
    ).rejects.toMatchObject({ code: "stale_deferral" });
    await expect(
      decideDeferral(db, accountant, { id, version: 1, decision: "rejected" }, deps),
    ).rejects.toThrow();
    await decideDeferral(
      db,
      accountant,
      { id, version: 1, decision: "approved", note: "OK" },
      deps,
    );
    await expect(
      decideDeferral(db, accountant, { id, version: 2, decision: "rejected", note: "nu" }, deps),
    ).rejects.toMatchObject({ code: "deferral_decided" });

    const moved = (await listOpenItems(db, accountant, { clientId }, deps)).items[0]!;
    expect(moved).toMatchObject({ dueDate: "2027-01-15", originalDue: due, overdue: false });
    const row = (await listReceivables(db, accountant, deps)).rows.find(
      (r) => r.clientId === clientId,
    );
    expect(row).toMatchObject({ status: "open", overdueBani: 0n });

    // A later request starts from the moved date; a rejection leaves it.
    const { id: second } = await requestDeferral(
      db,
      manager,
      { kind: "statement", id: item!.id, toDue: "2027-03-01", reason: "Din nou" },
      deps,
    );
    await decideDeferral(
      db,
      accountant,
      { id: second, version: 1, decision: "rejected", note: "Nu mai amânăm" },
      deps,
    );
    expect((await listOpenItems(db, accountant, { clientId }, deps)).items[0]!.dueDate).toBe(
      "2027-01-15",
    );

    const history = await listDeferrals(db, accountant, { clientId });
    expect(history.map((d) => [d.status, d.fromDue, d.toDue])).toEqual([
      ["rejected", "2027-01-15", "2027-03-01"],
      ["approved", due, "2027-01-15"],
    ]);
    expect(history[0]).toMatchObject({ kind: "statement", decisionNote: "Nu mai amânăm" });
    expect(history[0]!.itemLabel).toBeTruthy();

    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${item!.id}
         AND action LIKE 'billing.deferral.%' ORDER BY id`);
    expect(audit.rows.map((r) => r.action)).toEqual([
      "billing.deferral.request",
      "billing.deferral.approve",
      "billing.deferral.request",
      "billing.deferral.reject",
    ]);
  });

  it("splits debts by department from the item type, in the list and in reporting", async () => {
    const clientId = await newClient();
    const types = await listReceivableTypes(db, accountant);
    const typeOf = (code: string) => types.find((x) => x.code === code)!.id;
    const { receivableId: install } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: typeOf("installation"),
        description: "Montaj avans",
        amountBani: 70_000,
        issueDate: "2026-11-01",
        dueDate: "2026-11-15",
      },
      deps,
    );
    await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: typeOf("office"),
        description: "Chirie",
        amountBani: 20_000,
        issueDate: "2026-11-01",
        dueDate: "2026-12-20",
      },
      deps,
    );
    const items = (await listOpenItems(db, accountant, { clientId }, deps)).items;
    expect(items.map((i) => [i.label, i.department]).toSorted()).toEqual([
      ["Chirie", "other"],
      ["Montaj avans", "installation"],
    ]);
    expect(
      (
        await listOpenItems(db, accountant, { clientId, department: "installation" }, deps)
      ).items.map((i) => i.id),
    ).toEqual([install]);

    // A receivable deferral moves its date the same way.
    const { id } = await requestDeferral(
      db,
      accountant,
      { kind: "receivable", id: install, toDue: "2027-01-10", reason: "Avans amânat" },
      deps,
    );
    await decideDeferral(db, accountant, { id, version: 1, decision: "approved" }, deps);

    await db.execute(sql`SELECT reporting.refresh_all()`);
    const { rows } = await db.execute<{ due: string; dept: string; out: string }>(sql`
      SELECT due_date::text AS due, department AS dept, outstanding_bani::text AS out
        FROM reporting.mv_receivable_by_client_due WHERE client_id = ${clientId}
       ORDER BY department`);
    expect(rows).toEqual([
      { due: "2027-01-10", dept: "installation", out: "70000" },
      { due: "2026-12-20", dept: "other", out: "20000" },
    ]);
  });

  it("refuses an item that does not exist, and approving one voided meanwhile", async () => {
    const clientId = await newClient();
    const office = (await listReceivableTypes(db, accountant)).find((x) => x.code === "office")!;
    const { receivableId } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: office.id,
        description: "Chirie",
        amountBani: 10_000,
        issueDate: "2026-11-01",
        dueDate: "2026-11-20",
      },
      deps,
    );
    const { id } = await requestDeferral(
      db,
      accountant,
      { kind: "receivable", id: receivableId, toDue: "2027-01-10", reason: "Amânare" },
      deps,
    );
    await voidReceivable(db, accountant, { receivableId, reason: "Introdus greșit" }, deps);
    await expect(
      decideDeferral(db, accountant, { id, version: 1, decision: "approved" }, deps),
    ).rejects.toMatchObject({ code: "item_paid" });
    await decideDeferral(
      db,
      accountant,
      { id, version: 1, decision: "rejected", note: "Anulat" },
      deps,
    );

    await expect(
      requestDeferral(
        db,
        accountant,
        { kind: "receivable", id: newId(), toDue: "2027-01-10", reason: "x" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
