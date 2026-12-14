import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addReceivable,
  allocatePayment,
  approveStatements,
  checkPaidTotals,
  createReceivableType,
  generatePeriod,
  getPayment,
  isLockedFrom,
  listBilledClientIds,
  listOpenItems,
  listReceivables,
  listReceivableTypes,
  recordPayment,
  reverseAllocation,
  saveCompanyProfile,
  updateReceivableType,
  voidPayment,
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
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * CRM revision 1, remarks 9 and 10 (ADR-074): receivables added by hand,
 * the managed type list, and payments "against" a type.
 */
describeWithDb("billing receivables added by hand", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let servicing: UserActor;
  let admin: UserActor;
  const t0 = new Date("2026-12-02T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now: () => t0 };

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  const randomIdno = () =>
    `10${Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("")}`;

  /** A residential client (no VAT) billed 1 000 lei a month from `month`. */
  async function billedClient(month: string) {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Client ${newId().slice(-8)} SRL`,
      legalAddress: "str. Ismail 5, Chișinău",
      idno: randomIdno(),
      documentLocale: "ro",
    });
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
    return clientId;
  }

  async function approveMonth(month: string) {
    await generatePeriod(db, accountant, { month }, deps);
    await approveStatements(db, accountant, { month }, deps);
  }

  async function statementsOf(clientId: string) {
    const { rows } = await db.execute<{
      id: string;
      month: string;
      total: string;
      paid: string;
      status: string;
    }>(sql`
      SELECT id, period_month::text AS month, total_bani::text AS total, paid_bani::text AS paid,
             payment_status AS status
        FROM billing.statement WHERE client_id = ${clientId} ORDER BY period_month`);
    return rows;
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
    servicing = actor(await createUser(db, { role: "servicing" }), "servicing", [
      "register.read",
      "billing.receivables.read",
    ]);
    admin = actor(await createUser(db, { role: "admin" }), "admin", [
      "register.read",
      "billing.receivable_type.manage",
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

  const typeId = async (code: string) =>
    (await listReceivableTypes(db, accountant)).find((x) => x.code === code)!.id;

  async function receivableRow(id: string) {
    const { rows } = await db.execute<{ paid: string; voided: boolean }>(sql`
      SELECT paid_bani::text AS paid, voided_at IS NOT NULL AS voided
        FROM billing.manual_receivable WHERE id = ${id}`);
    return rows[0];
  }

  it("keeps one managed type list: five built in, the accountant and the admin add and archive", async () => {
    const seeded = await listReceivableTypes(db, accountant);
    expect(seeded.map((x) => x.code).toSorted()).toEqual([
      "installation",
      "maintenance",
      "office",
      "other",
      "project_contract",
    ]);
    const { typeId: rent } = await createReceivableType(db, accountant, { name: "Rent" }, deps);
    await expect(createReceivableType(db, admin, { name: "  rent " }, deps)).rejects.toMatchObject({
      code: "type_name_taken",
    });
    const { typeId: deposit } = await createReceivableType(db, admin, { name: "Deposit" }, deps);
    await expect(createReceivableType(db, servicing, { name: "Nope" }, deps)).rejects.toMatchObject(
      { code: "forbidden" },
    );
    // The admin has no billing.read but reads the list it manages.
    expect((await listReceivableTypes(db, admin)).some((x) => x.id === deposit)).toBe(true);

    await updateReceivableType(
      db,
      admin,
      { typeId: deposit, name: "Deposit", archived: true },
      deps,
    );
    const clientId = await billedClient("2026-06");
    await expect(
      addReceivable(
        db,
        accountant,
        {
          clientId,
          typeId: deposit,
          description: "Garanție",
          amountBani: 10_000,
          issueDate: "2026-11-01",
          dueDate: "2026-11-30",
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "unknown_type" });
    expect(rent).toBeTruthy();
    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${deposit} ORDER BY id`);
    expect(audit.rows.map((r) => r.action)).toEqual([
      "billing.receivable_type.create",
      "billing.receivable_type.update",
    ]);
  });

  it("adds a receivable a client owes outside statements; it is owed, itemized and payable", async () => {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Chiriaș ${newId().slice(-8)} SRL`,
      legalAddress: "str. Ismail 7, Chișinău",
      idno: randomIdno(),
      documentLocale: "ro",
    });
    const office = await typeId("office");
    await expect(
      addReceivable(
        db,
        accountant,
        {
          clientId,
          typeId: office,
          description: "Chirie decembrie",
          amountBani: 50_000,
          issueDate: "2026-12-03",
          dueDate: "2026-12-10",
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "issued_in_future" });
    await expect(
      addReceivable(
        db,
        accountant,
        {
          clientId,
          typeId: office,
          description: "Chirie",
          amountBani: 50_000,
          issueDate: "2026-11-10",
          dueDate: "2026-11-01",
        },
        deps,
      ),
    ).rejects.toThrow();
    await expect(
      addReceivable(
        db,
        servicing,
        {
          clientId,
          typeId: office,
          description: "Chirie",
          amountBani: 50_000,
          issueDate: "2026-11-01",
          dueDate: "2026-11-10",
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });

    const { receivableId } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: office,
        description: "Chirie noiembrie",
        amountBani: 50_000,
        issueDate: "2026-11-01",
        dueDate: "2026-11-10",
      },
      deps,
    );
    // Owed like a statement: in the per-client totals, overdue after its due date.
    const row = (await listReceivables(db, accountant, deps)).rows.find(
      (r) => r.clientId === clientId,
    );
    expect(row).toMatchObject({ status: "overdue", outstandingBani: 50_000n, statements: 1 });
    expect(await listBilledClientIds(db, accountant)).toContain(clientId);
    const items = (await listOpenItems(db, accountant, { clientId }, deps)).items;
    expect(items).toEqual([
      expect.objectContaining({
        kind: "receivable",
        id: receivableId,
        typeId: office,
        label: "Chirie noiembrie",
        outstandingBani: 50_000n,
        overdue: true,
      }),
    ]);
    expect(
      (await listOpenItems(db, accountant, { clientId, from: "2026-11-02" }, deps)).items,
    ).toEqual([]);
    await expect(listOpenItems(db, servicing, {}, deps)).rejects.toMatchObject({
      code: "forbidden",
    });

    // A voided receivable with nothing paid leaves the list.
    const { receivableId: wrong } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: office,
        description: "Greșit",
        amountBani: 1_000,
        issueDate: "2026-11-02",
        dueDate: "2026-11-10",
      },
      deps,
    );
    await voidReceivable(db, accountant, { receivableId: wrong, reason: "Introdus greșit" }, deps);
    await expect(
      voidReceivable(db, accountant, { receivableId: wrong, reason: "Introdus greșit" }, deps),
    ).rejects.toMatchObject({ code: "receivable_voided" });
    expect(
      (await listOpenItems(db, accountant, { clientId }, deps)).items.map((i) => i.id),
    ).toEqual([receivableId]);
  });

  it("pays only items of the type a payment is against, oldest first otherwise", async () => {
    const clientId = await billedClient("2026-07");
    await approveMonth("2026-07");
    const [july] = await statementsOf(clientId);
    const office = await typeId("office");
    const maintenance = await typeId("maintenance");
    const { receivableId: rent } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: office,
        description: "Chirie iulie",
        amountBani: 40_000,
        issueDate: "2026-07-01",
        dueDate: "2026-07-05",
      },
      deps,
    );
    // The statement's type is derived: a servicing month is Maintenance.
    const items = (await listOpenItems(db, accountant, { clientId }, deps)).items;
    expect(items.find((i) => i.kind === "statement")?.typeId).toBe(maintenance);
    expect(
      (await listOpenItems(db, accountant, { clientId, typeId: office }, deps)).items.map(
        (i) => i.id,
      ),
    ).toEqual([rent]);

    // Against Office: the rent, never the statement; the rest stays as credit.
    const office1 = await recordPayment(
      db,
      accountant,
      {
        clientId,
        receivedOn: "2026-11-20",
        amountBani: 50_000,
        method: "bank_transfer",
        againstTypeId: office,
      },
      deps,
    );
    expect(office1.allocated).toEqual([{ receivableId: rent, amountBani: 40_000n }]);
    expect(await receivableRow(rent)).toEqual({ paid: "40000", voided: false });
    expect((await statementsOf(clientId))[0]).toMatchObject({ paid: "0" });
    const view = await getPayment(db, accountant, { paymentId: office1.paymentId });
    expect(view.payment.receivableTypeId).toBe(office);
    expect(view.allocations).toEqual([
      expect.objectContaining({
        receivableId: rent,
        description: "Chirie iulie",
        statementId: null,
      }),
    ]);

    // Its credit, applied oldest first later, still keeps to Office: nothing left to pay there.
    expect(
      (
        await allocatePayment(
          db,
          accountant,
          { paymentId: office1.paymentId, allocate: "oldest" },
          deps,
        )
      ).allocated,
    ).toEqual([]);

    // A paid receivable can't be voided until the payment is taken off it.
    await expect(
      voidReceivable(db, accountant, { receivableId: rent, reason: "Anulat de client" }, deps),
    ).rejects.toMatchObject({ code: "receivable_paid" });
    await reverseAllocation(
      db,
      accountant,
      { allocationId: view.allocations[0]!.id, reason: "Plată greșită" },
      deps,
    );
    expect(await receivableRow(rent)).toEqual({ paid: "0", voided: false });

    // No type: oldest due first across both, the rent (due 5 July) before the statement.
    const any = await recordPayment(
      db,
      accountant,
      { clientId, receivedOn: "2026-11-21", amountBani: 60_000, method: "cash" },
      deps,
    );
    expect(any.allocated).toEqual([
      { receivableId: rent, amountBani: 40_000n },
      { statementId: july!.id, amountBani: 20_000n },
    ]);
    // Listed explicitly, a receivable of another client is refused.
    const other = await billedClient("2026-07");
    const { receivableId: theirs } = await addReceivable(
      db,
      accountant,
      {
        clientId: other,
        typeId: office,
        description: "Alt client",
        amountBani: 5_000,
        issueDate: "2026-07-01",
        dueDate: "2026-07-05",
      },
      deps,
    );
    await expect(
      allocatePayment(
        db,
        accountant,
        { paymentId: office1.paymentId, allocate: [{ receivableId: theirs, amountBani: 1_000n }] },
        deps,
      ),
    ).rejects.toMatchObject({ code: "allocation_refused" });

    // Voiding a payment takes it off the receivable too.
    await voidPayment(db, accountant, { paymentId: any.paymentId, reason: "Dublură" }, deps);
    expect(await receivableRow(rent)).toEqual({ paid: "0", voided: false });
    expect((await checkPaidTotals(db, accountant)).mismatched).toEqual([]);
  });

  it("keeps a receivable's money in the database: no edits of amount, no removal, one target", async () => {
    const clientId = await billedClient("2026-05");
    const { receivableId } = await addReceivable(
      db,
      accountant,
      {
        clientId,
        typeId: await typeId("other"),
        description: "Diverse",
        amountBani: 7_000,
        issueDate: "2026-05-02",
        dueDate: "2026-05-20",
      },
      deps,
    );
    await expect(
      db.execute(
        sql`UPDATE billing.manual_receivable SET amount_bani = 1 WHERE id = ${receivableId}`,
      ),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`DELETE FROM billing.manual_receivable WHERE id = ${receivableId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`UPDATE billing.manual_receivable SET paid_bani = 5 WHERE id = ${receivableId}`,
      ),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`UPDATE billing.manual_receivable SET type_id = ${await typeId("office")} WHERE id = ${receivableId}`,
      ),
    ).rejects.toThrow();
    // Inserted behind the service with money already "paid": refused at commit.
    await expect(
      db.execute(sql`
        INSERT INTO billing.manual_receivable
          (id, client_id, type_id, description, amount_bani, paid_bani, issue_date, due_date, created_by)
        VALUES (${newId()}, ${clientId}, ${await typeId("other")}, 'x', 100, 50,
                '2026-05-02', '2026-05-20', ${accountant.userId})`),
    ).rejects.toThrow();
    const { paymentId } = await recordPayment(
      db,
      accountant,
      { clientId, receivedOn: "2026-11-01", amountBani: 1_000, method: "cash", allocate: "none" },
      deps,
    );
    await approveMonth("2026-05");
    const [st] = await statementsOf(clientId);
    expect(st).toBeDefined();
    await expect(
      db.execute(sql`
        INSERT INTO billing.payment_allocation
          (id, payment_id, statement_id, receivable_id, client_id, amount_bani, allocated_by)
        VALUES (${newId()}, ${paymentId}, ${st!.id}, ${receivableId}, ${clientId}, 100,
                ${accountant.userId})`),
    ).rejects.toThrow();
  });
});
