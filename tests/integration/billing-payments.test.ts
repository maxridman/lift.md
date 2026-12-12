import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  allocatePayment,
  approveStatements,
  checkPaidTotals,
  generatePeriod,
  getClientAccount,
  getPayment,
  isLockedFrom,
  listPayments,
  listReceivables,
  recordPayment,
  reverseAllocation,
  saveCompanyProfile,
  voidPayment,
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
 * M2 phase 11 (plan row 11, ADR-055): payments, allocations and receivables.
 * "Over-allocation refused; another client's statement refused; overdue
 * follows the injected clock."
 */
describeWithDb("billing payments", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let servicing: UserActor;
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

  it("applies a payment oldest first, keeps the rest as credit, and judges overdue by the clock", async () => {
    const clientId = await billedClient("2026-08");
    await approveMonth("2026-08");
    await approveMonth("2026-09");
    const [aug, sep] = await statementsOf(clientId);
    expect(aug).toMatchObject({ total: "100000", status: "unpaid" });

    // Before any due date nothing is overdue; a month later August is.
    const early = await listReceivables(db, accountant, {
      now: () => new Date("2026-09-01T09:00:00Z"),
    });
    expect(early.rows.find((r) => r.clientId === clientId)).toMatchObject({
      status: "open",
      overdueBani: 0n,
    });
    const late = await listReceivables(db, accountant, deps);
    expect(late.rows.find((r) => r.clientId === clientId)).toMatchObject({
      status: "overdue",
      outstandingBani: 200_000n,
      overdueBani: 200_000n,
      // August is due 15 days after its issue date (the last day of the month).
      oldestOverdue: "2026-09-15",
    });

    // 1 500 lei: August paid, September half, nothing left.
    const first = await recordPayment(
      db,
      accountant,
      {
        clientId,
        receivedOn: "2026-11-20",
        amountBani: 150_000,
        method: "bank_transfer",
        reference: "OP 123",
      },
      deps,
    );
    expect(first.allocated).toEqual([
      { statementId: aug!.id, amountBani: 100_000n },
      { statementId: sep!.id, amountBani: 50_000n },
    ]);
    expect((await statementsOf(clientId)).map((s) => [s.paid, s.status])).toEqual([
      ["100000", "paid"],
      ["50000", "partial"],
    ]);

    // 800 lei more: 500 to September, 300 stays as credit.
    const second = await recordPayment(
      db,
      accountant,
      { clientId, receivedOn: "2026-12-01", amountBani: 80_000, method: "cash" },
      deps,
    );
    expect(second.allocated).toEqual([{ statementId: sep!.id, amountBani: 50_000n }]);
    const row = (await listReceivables(db, accountant, deps)).rows.find(
      (r) => r.clientId === clientId,
    );
    expect(row).toMatchObject({ status: "credit", outstandingBani: 0n, creditBani: 30_000n });
    expect(row?.clientName).toMatch(/^Client /);

    const account = await getClientAccount(db, accountant, { clientId }, deps);
    expect(account.statements.every((s) => s.paymentStatus === "paid" && !s.overdue)).toBe(true);
    expect(account.payments.map((p) => p.creditBani)).toEqual([30_000n, 0n]);
    expect((await checkPaidTotals(db, accountant)).mismatched).toEqual([]);

    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${first.paymentId} ORDER BY id`);
    expect(audit.rows.map((r) => r.action)).toEqual([
      "billing.payment.record",
      "billing.payment.allocate",
    ]);
  });

  it("refuses over-allocation, another client's statement and a future date; reverses and voids", async () => {
    const clientId = await billedClient("2026-10");
    const other = await billedClient("2026-10");
    await approveMonth("2026-10");
    const [oct] = await statementsOf(clientId);
    const [otherOct] = await statementsOf(other);

    await expect(
      recordPayment(
        db,
        accountant,
        { clientId, receivedOn: "2026-12-03", amountBani: 1, method: "cash" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "received_in_future" });
    await expect(
      recordPayment(
        db,
        accountant,
        { clientId, receivedOn: "2019-12-31", amountBani: 1, method: "cash" },
        deps,
      ),
    ).rejects.toThrow();
    await expect(
      recordPayment(
        db,
        accountant,
        { clientId: newId(), receivedOn: "2026-11-25", amountBani: 1, method: "cash" },
        deps,
      ),
    ).rejects.toMatchObject({ status: 404 });

    const { paymentId } = await recordPayment(
      db,
      accountant,
      {
        clientId,
        receivedOn: "2026-11-25",
        amountBani: 60_000,
        method: "bank_transfer",
        allocate: "none",
      },
      deps,
    );
    await expect(
      allocatePayment(db, accountant, {
        paymentId,
        allocate: [{ statementId: otherOct!.id, amountBani: 10_000 }],
      }),
    ).rejects.toMatchObject({ code: "allocation_refused" });
    await expect(
      allocatePayment(db, accountant, {
        paymentId,
        allocate: [{ statementId: oct!.id, amountBani: 100_001 }],
      }),
    ).rejects.toMatchObject({ code: "allocation_refused" });
    await expect(
      allocatePayment(db, accountant, {
        paymentId,
        allocate: [{ statementId: oct!.id, amountBani: 70_000 }],
      }),
    ).rejects.toMatchObject({ code: "over_allocated" });

    await allocatePayment(db, accountant, {
      paymentId,
      allocate: [{ statementId: oct!.id, amountBani: 40_000 }],
    });
    const view = await getPayment(db, accountant, { paymentId });
    expect(view.payment.creditBani).toBe(20_000n);
    expect(view.open.map((s) => s.id)).toEqual([oct!.id]);

    // The database backs the service: no edit, no allocation past the payment at commit.
    await expect(
      db.execute(sql`UPDATE billing.payment SET amount_bani = 1 WHERE id = ${paymentId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`
        INSERT INTO billing.payment_allocation (id, payment_id, statement_id, client_id, amount_bani, allocated_by)
        VALUES (${newId()}, ${paymentId}, ${oct!.id}, ${clientId}, 30000, ${accountant.userId})`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`UPDATE billing.payment SET client_id = ${other} WHERE id = ${paymentId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`DELETE FROM billing.payment_allocation WHERE payment_id = ${paymentId}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`DELETE FROM billing.payment WHERE id = ${paymentId}`),
    ).rejects.toThrow();
    // A bank line without a known payer (M3) gets its client once.
    const unknownId = newId();
    const bankAccountId = newId();
    const bankLineId = newId();
    await db.execute(sql`
      INSERT INTO bank.bank_account (id, iban, label, created_by)
      VALUES (${bankAccountId}, 'MD00FT000000000000000PAY', 'Main', ${accountant.userId})`);
    await db.execute(sql`
      INSERT INTO bank.bank_transaction (id, bank_account_id, booking_date, direction, amount_bani, dedup_hash)
      VALUES (${bankLineId}, ${bankAccountId}, '2026-11-20', 'credit', 5000, ${"0".repeat(63) + "1"})`);
    await db.execute(sql`
      INSERT INTO billing.payment (id, received_on, amount_bani, method, source, bank_transaction_id, recorded_by)
      VALUES (${unknownId}, '2026-11-20', 5000, 'bank_transfer', 'bank_feed', ${bankLineId}, ${accountant.userId})`);
    await expect(
      allocatePayment(db, accountant, { paymentId: unknownId, allocate: "oldest" }),
    ).rejects.toMatchObject({ code: "payment_unidentified" });
    await db.execute(
      sql`UPDATE billing.payment SET client_id = ${clientId} WHERE id = ${unknownId}`,
    );
    await expect(
      db.execute(sql`UPDATE billing.payment SET client_id = ${other} WHERE id = ${unknownId}`),
    ).rejects.toThrow();
    // Left unallocated: the rest of this test counts on one allocation only.

    const allocationId = view.allocations[0]!.id;
    await reverseAllocation(db, accountant, { allocationId, reason: "wrong statement" });
    await expect(reverseAllocation(db, accountant, { allocationId })).rejects.toMatchObject({
      code: "already_reversed",
    });
    expect((await statementsOf(clientId))[0]).toMatchObject({ paid: "0", status: "unpaid" });

    await allocatePayment(db, accountant, { paymentId, allocate: "oldest" });
    expect((await statementsOf(clientId))[0]).toMatchObject({ paid: "60000", status: "partial" });
    await expect(voidPayment(db, accountant, { paymentId, reason: "no" })).rejects.toThrow();
    await expect(
      voidPayment(db, accountant, { paymentId, reason: "recorded twice" }),
    ).resolves.toEqual({ reversed: 1 });
    expect((await statementsOf(clientId))[0]).toMatchObject({ paid: "0", status: "unpaid" });
    await expect(
      voidPayment(db, accountant, { paymentId, reason: "recorded twice" }),
    ).rejects.toMatchObject({ code: "payment_voided" });
    await expect(
      allocatePayment(db, accountant, { paymentId, allocate: "oldest" }),
    ).rejects.toMatchObject({ code: "payment_voided" });
    expect((await listPayments(db, accountant, { clientId }))[0]).toMatchObject({
      creditBani: 0n,
      voidReason: "recorded twice",
    });
  });

  it("lets servicing see who owes, not payments or statements; the nightly check finds drift", async () => {
    const clientId = await billedClient("2026-07");
    await approveMonth("2026-07");
    const rows = (await listReceivables(db, servicing, deps)).rows;
    expect(rows.find((r) => r.clientId === clientId)?.status).toBe("overdue");
    await expect(listPayments(db, servicing)).rejects.toMatchObject({ status: 403 });
    await expect(getClientAccount(db, servicing, { clientId })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      recordPayment(
        db,
        servicing,
        { clientId, receivedOn: "2026-11-01", amountBani: 1, method: "cash" },
        deps,
      ),
    ).rejects.toMatchObject({ status: 403 });
    const technician = actor(newId(), "technician", ["servicing.read"]);
    await expect(listReceivables(db, technician, deps)).rejects.toMatchObject({ status: 403 });

    const [jul] = await statementsOf(clientId);
    // Since 0029 the database refuses drift at commit, so the nightly check is a
    // second line: it still finds drift that got past a disabled trigger.
    await expect(
      db.execute(sql`UPDATE billing.statement SET paid_bani = 1 WHERE id = ${jul!.id}`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/allocations sum/) } });
    await db.execute(sql`ALTER TABLE billing.statement DISABLE TRIGGER statement_money_consistent`);
    await db.execute(sql`UPDATE billing.statement SET paid_bani = 1 WHERE id = ${jul!.id}`);
    const worker = systemActor("worker:billing.check", ["billing.read"], { requestId: newId() });
    expect((await checkPaidTotals(db, worker)).mismatched).toEqual([jul!.id]);
    await db.execute(sql`UPDATE billing.statement SET paid_bani = 0 WHERE id = ${jul!.id}`);
    await db.execute(sql`ALTER TABLE billing.statement ENABLE TRIGGER statement_money_consistent`);
  });
});
