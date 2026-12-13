import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  archiveExpenseRule,
  assignCategory,
  confirmSuggestion,
  getBankTransaction,
  listBankTransactions,
  listExpenseRules,
  matchManually,
  rejectSuggestion,
  reverseMatch,
  runMatching,
} from "../../src/modules/bank";
import {
  approveStatements,
  generatePeriod,
  isLockedFrom,
  listReceivables,
  saveCompanyProfile,
  voidPayment,
} from "../../src/modules/billing";
import {
  addBankAccount,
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
import { ibanCheckDigits } from "../../src/platform/iban";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M3 phase 6 (plan row 6, acceptance 2 and 3): matching service and the
 * billing bridge against real Postgres. Statements come from the real
 * billing flow; bank lines are inserted directly (the import is phase 4's).
 */
const BANK_FEES = "01940000-0000-7000-8000-000000000001";
const OTHER_INCOME = "01940000-0000-7000-8000-000000000011";

describeWithDb("bank matching", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let servicing: UserActor;
  let bankAccountId: string;
  const t0 = new Date("2026-12-12T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now: () => t0 };
  const worker = () =>
    systemActor("worker:bank.match", ["bank.match", "billing.read", "register.read"], {
      requestId: newId(),
    });

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const digits = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
  const iban = () => {
    const bban = `FT${digits(18)}`;
    return `MD${ibanCheckDigits("MD", bban)}${bban}`;
  };

  /** A residential client billed 1 000 lei a month from `month`, with its own IBAN. */
  async function billedClient(month: string) {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Client ${newId().slice(-8)} SRL`,
      legalAddress: "str. Ismail 5, Chișinău",
      idno: `10${digits(11)}`,
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    // Always with a digit: the purpose parser ignores words without one (8 random hex letters can have none).
    const contractNumber = `C-7${newId().slice(-8)}`;
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: contractNumber,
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
    const clientIban = iban();
    await addBankAccount(db, accountant, { clientId, iban: clientIban });
    return { clientId, clientIban, contractNumber };
  }

  async function approveMonth(month: string) {
    await generatePeriod(db, accountant, { month }, deps);
    await approveStatements(db, accountant, { month }, deps);
  }

  async function statementsOf(clientId: string) {
    const { rows } = await db.execute<{ id: string; number: string; paid: string; status: string }>(
      sql`SELECT id, number, paid_bani::text AS paid, payment_status AS status
            FROM billing.statement WHERE client_id = ${clientId} ORDER BY period_month`,
    );
    return rows;
  }

  /** Gives the client's invoice of `month` an e-Factura number. */
  async function efactura(clientId: string, month: string, seria: string, number: string) {
    await db.execute(sql`
      INSERT INTO billing.efactura_submission (id, invoice_id, gateway, state, seria, number, requested_by)
      SELECT ${newId()}, i.id, 'fake', 'signed', ${seria}, ${number}, ${accountant.userId}
        FROM billing.invoice i
       WHERE i.client_id = ${clientId} AND i.period_month = ${`${month}-01`}::date
       ORDER BY i.version_no DESC LIMIT 1`);
  }

  /** A committed-looking import holding the given lines. */
  async function importLines(
    lines: {
      direction?: "credit" | "debit";
      amountBani: number;
      purpose?: string;
      iban?: string;
      idno?: string;
    }[],
  ) {
    const fileId = newId();
    const importId = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by)
      VALUES (${fileId}, 'files', ${`bank/${fileId}`}, 's.xml', 'application/xml', 10, ${digits(64).replace(/[0-9]/g, "a")}, 'bank', ${accountant.userId})`);
    await db.execute(sql`
      INSERT INTO bank.bank_import (id, file_id, file_sha256, created_by)
      VALUES (${importId}, ${fileId}, ${newId().replace(/-/g, "").padEnd(64, "0")}, ${accountant.userId})`);
    const ids: string[] = [];
    for (const l of lines) {
      const id = newId();
      ids.push(id);
      await db.execute(sql`
        INSERT INTO bank.bank_transaction (id, bank_account_id, import_id, booking_date, direction, amount_bani,
                                           counterparty_iban, counterparty_idno, purpose, dedup_hash)
        VALUES (${id}, ${bankAccountId}, ${importId}, '2026-12-10', ${l.direction ?? "credit"}, ${l.amountBani},
                ${l.iban ?? null}, ${l.idno ?? null}, ${l.purpose ?? null},
                ${id.replace(/-/g, "").padEnd(64, "0")})`);
    }
    return { importId, ids };
  }

  const lineOf = async (id: string) =>
    (
      await db.execute<{ status: string }>(
        sql`SELECT status FROM bank.bank_transaction WHERE id = ${id}`,
      )
    ).rows[0]!.status;
  const suggestionsOf = async (id: string) =>
    (
      await db.execute<{
        id: string;
        rule: string;
        client_id: string | null;
        status: string;
        plan: unknown;
      }>(
        sql`SELECT id, rule, client_id, status, plan FROM bank.match_suggestion
             WHERE bank_transaction_id = ${id} ORDER BY created_at, rank`,
      )
    ).rows;
  const paymentsOf = async (id: string) =>
    (
      await db.execute<{ id: string; voided: boolean; source: string; client_id: string }>(
        sql`SELECT id, voided_at IS NOT NULL AS voided, source, client_id FROM billing.payment
             WHERE bank_transaction_id = ${id} ORDER BY created_at`,
      )
    ).rows;
  const auditOf = async (id: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);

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
    bankAccountId = newId();
    await db.execute(sql`
      INSERT INTO bank.bank_account (id, iban, label, created_by)
      VALUES (${bankAccountId}, ${iban()}, 'Main', ${accountant.userId})`);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("rule 1 pays a quoted e-Factura invoice on the committer's behalf, audited in both modules", async () => {
    const a = await billedClient("2026-06");
    await approveMonth("2026-06");
    await efactura(a.clientId, "2026-06", "EBO", "0478701672");
    const { importId, ids } = await importLines([
      { amountBani: 100_000, purpose: "Plata pentru deservire conform factura EBO478701672" },
    ]);
    const counts = await runMatching(
      db,
      worker(),
      { importId },
      { auto: accountant, now: () => t0 },
    );
    expect(counts).toMatchObject({ auto: 1, suggested: 0, unmatched: 0 });
    expect(await lineOf(ids[0]!)).toBe("matched");
    expect(await statementsOf(a.clientId)).toMatchObject([{ status: "paid", paid: "100000" }]);
    expect(await paymentsOf(ids[0]!)).toMatchObject([
      { voided: false, source: "bank_feed", client_id: a.clientId },
    ]);
    expect(await auditOf(ids[0]!)).toEqual(["bank.match.auto"]);
    const [payment] = await paymentsOf(ids[0]!);
    expect(await auditOf(payment!.id)).toEqual([
      "billing.payment.record",
      "billing.payment.allocate",
    ]);
    const events = await db.execute<{ event_type: string }>(
      sql`SELECT event_type FROM platform.outbox WHERE aggregate_id = ${ids[0]!}`,
    );
    expect(events.rows.map((e) => e.event_type)).toEqual(["bank.transaction.matched.v1"]);

    // A second run changes nothing.
    expect(await runMatching(db, worker(), { importId }, { auto: accountant })).toMatchObject({
      auto: 0,
      skipped: 0,
    });
    expect(await paymentsOf(ids[0]!)).toHaveLength(1);
  });

  it("without the committer's payment right rule 1 waits as a suggestion; confirming twice pays once", async () => {
    const a = await billedClient("2026-07");
    await approveMonth("2026-07");
    const [st] = await statementsOf(a.clientId);
    const { importId, ids } = await importLines([
      { amountBani: 100_000, purpose: `Achitare ${st!.number}` },
    ]);
    const reader = actor(accountant.userId, "accounting", ["bank.match"]);
    expect(await runMatching(db, worker(), { importId }, { auto: reader })).toMatchObject({
      suggested: 1,
    });
    const [s] = await suggestionsOf(ids[0]!);
    expect(s).toMatchObject({ rule: "R1", client_id: a.clientId, status: "open" });
    expect(await lineOf(ids[0]!)).toBe("suggested");

    const results = await Promise.allSettled([
      confirmSuggestion(db, accountant, { suggestionId: s!.id }),
      confirmSuggestion(db, accountant, { suggestionId: s!.id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: "already_matched" });
    expect(await paymentsOf(ids[0]!)).toHaveLength(1);
    expect(await statementsOf(a.clientId)).toMatchObject([{ status: "paid" }]);
    expect((await suggestionsOf(ids[0]!))[0]).toMatchObject({ status: "accepted" });
  });

  it("a payer known by IBAN is suggested; reversing voids the payment and the line can be matched again", async () => {
    const b = await billedClient("2026-08");
    await approveMonth("2026-08");
    const { importId, ids } = await importLines([
      { amountBani: 100_000, purpose: "Servicii lift", iban: b.clientIban },
    ]);
    await runMatching(db, worker(), { importId }, { auto: accountant });
    const [s] = await suggestionsOf(ids[0]!);
    expect(s).toMatchObject({ rule: "R3", client_id: b.clientId });
    await confirmSuggestion(db, accountant, { suggestionId: s!.id });
    expect(await statementsOf(b.clientId)).toMatchObject([{ status: "paid" }]);

    await expect(
      reverseMatch(db, accountant, { transactionId: ids[0]!, reason: "too" }),
    ).rejects.toThrow();
    // Billing will not void it behind the bank's back.
    const [live] = await paymentsOf(ids[0]!);
    await expect(
      voidPayment(db, accountant, { paymentId: live!.id, reason: "Voided from billing" }),
    ).rejects.toMatchObject({ code: "bank_payment" });
    await reverseMatch(db, accountant, { transactionId: ids[0]!, reason: "Wrong client chosen" });
    expect(await lineOf(ids[0]!)).toBe("unmatched");
    expect(await statementsOf(b.clientId)).toMatchObject([{ status: "unpaid", paid: "0" }]);
    expect(await paymentsOf(ids[0]!)).toMatchObject([{ voided: true }]);
    await expect(
      reverseMatch(db, accountant, { transactionId: ids[0]!, reason: "Again, by mistake" }),
    ).rejects.toMatchObject({ code: "not_matched" });

    // The partial unique index lets the line carry a new live payment.
    await matchManually(db, accountant, { transactionId: ids[0]!, clientId: b.clientId });
    expect(await paymentsOf(ids[0]!)).toMatchObject([{ voided: true }, { voided: false }]);
    expect(await auditOf(ids[0]!)).toEqual([
      "bank.match.suggest",
      "bank.match.confirm",
      "bank.match.reverse",
      "bank.match.confirm",
    ]);
    await expect(
      matchManually(db, accountant, { transactionId: ids[0]!, clientId: b.clientId }),
    ).rejects.toMatchObject({ code: "already_matched" });
    // The database itself keeps one live payment per bank line.
    await expect(
      db.execute(sql`
        INSERT INTO billing.payment (id, client_id, received_on, amount_bani, method, source, bank_transaction_id, recorded_by)
        VALUES (${newId()}, ${b.clientId}, '2026-12-10', 1, 'bank_transfer', 'bank_feed', ${ids[0]!}, ${accountant.userId})`),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
  });

  it("a contract number in the purpose identifies the payer", async () => {
    const e = await billedClient("2026-05");
    await approveMonth("2026-05");
    const { importId, ids } = await importLines([
      { amountBani: 100_000, purpose: `Plata conform contract nr. ${e.contractNumber}` },
    ]);
    await runMatching(db, worker(), { importId });
    const [s] = await suggestionsOf(ids[0]!);
    expect(s).toMatchObject({ rule: "R3", client_id: e.clientId });
    expect(s!.plan).toHaveLength(1);
  });

  it("an unknown payer stays unmatched; matched by hand with nothing owed it becomes credit", async () => {
    const c = await billedClient("2026-09");
    const { importId, ids } = await importLines([{ amountBani: 7_000, purpose: "Avans" }]);
    expect(await runMatching(db, worker(), { importId }, { auto: accountant })).toMatchObject({
      unmatched: 1,
    });
    expect(await lineOf(ids[0]!)).toBe("unmatched");
    await matchManually(db, accountant, {
      transactionId: ids[0]!,
      clientId: c.clientId,
      allocate: "none",
    });
    const { rows } = await listReceivables(db, accountant, deps);
    expect(rows.find((r) => r.clientId === c.clientId)).toMatchObject({ creditBani: 7_000n });
  });

  it("a rejected suggestion returns the line to unmatched", async () => {
    const d = await billedClient("2026-10");
    await approveMonth("2026-10");
    const { importId, ids } = await importLines([
      { amountBani: 55_000, purpose: "x", iban: d.clientIban },
    ]);
    await runMatching(db, worker(), { importId });
    const [s] = await suggestionsOf(ids[0]!);
    expect(s).toMatchObject({ rule: "R3", plan: [] });
    await rejectSuggestion(db, accountant, { suggestionId: s!.id });
    expect(await lineOf(ids[0]!)).toBe("unmatched");
    await expect(rejectSuggestion(db, accountant, { suggestionId: s!.id })).rejects.toMatchObject({
      code: "suggestion_closed",
    });
  });

  it("debits: a remembered category is suggested next time; a credit-only category is refused", async () => {
    const supplier = iban();
    const first = await importLines([
      { direction: "debit", amountBani: 1_500, purpose: "Comision", iban: supplier },
    ]);
    await runMatching(db, worker(), { importId: first.importId });
    expect(await lineOf(first.ids[0]!)).toBe("unmatched");
    await expect(
      assignCategory(db, accountant, { transactionId: first.ids[0]!, categoryId: OTHER_INCOME }),
    ).rejects.toMatchObject({ code: "category_not_applicable" });
    const { ruleId } = await assignCategory(db, accountant, {
      transactionId: first.ids[0]!,
      categoryId: BANK_FEES,
      remember: true,
    });
    expect(ruleId).not.toBeNull();
    expect(await lineOf(first.ids[0]!)).toBe("categorized");
    // The overview's spending links narrow the list by category code and month.
    const narrowed = async (input: { category?: string; month?: string }) =>
      (await listBankTransactions(db, accountant, { tab: "matched", ...input })).rows.map(
        (r) => r.id,
      );
    const { rows: booked } = await db.execute<{ m: string }>(
      sql`SELECT to_char(booking_date, 'YYYY-MM') AS m FROM bank.bank_transaction WHERE id = ${first.ids[0]!}`,
    );
    const month = booked[0]!.m;
    expect(await narrowed({ category: "bank_fees", month })).toContain(first.ids[0]);
    expect(await narrowed({ category: "salaries" })).not.toContain(first.ids[0]);
    expect(await narrowed({ month: month === "2001-01" ? "2001-02" : "2001-01" })).toEqual([]);

    const second = await importLines([
      { direction: "debit", amountBani: 1_700, purpose: "Comision dec", iban: supplier },
    ]);
    await runMatching(db, worker(), { importId: second.importId });
    const [s] = await suggestionsOf(second.ids[0]!);
    expect(s).toMatchObject({ rule: "E1", client_id: null, status: "open" });
    const matcherOnly = actor(accountant.userId, "accounting", ["bank.match"]);
    await expect(rejectSuggestion(db, matcherOnly, { suggestionId: s!.id })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await confirmSuggestion(db, accountant, { suggestionId: s!.id });
    expect(await lineOf(second.ids[0]!)).toBe("categorized");
    await reverseMatch(db, accountant, { transactionId: second.ids[0]!, reason: "Not a fee" });
    expect(await lineOf(second.ids[0]!)).toBe("unmatched");

    // The settings page lists the rule; archiving it stops the suggestion.
    const reader = actor(accountant.userId, "accounting", ["bank.read"]);
    expect((await listExpenseRules(db, reader)).find((r) => r.id === ruleId)).toMatchObject({
      categoryId: BANK_FEES,
      counterpartyIban: supplier,
    });
    await expect(archiveExpenseRule(db, reader, { id: ruleId! })).rejects.toBeInstanceOf(Forbidden);
    await archiveExpenseRule(db, accountant, { id: ruleId! });
    expect(await auditOf(ruleId!)).toContain("bank.rule.archive");
    expect((await listExpenseRules(db, reader)).some((r) => r.id === ruleId)).toBe(false);
    await expect(archiveExpenseRule(db, accountant, { id: ruleId! })).rejects.toMatchObject({
      code: "already_archived",
    });
    await expect(archiveExpenseRule(db, accountant, { id: newId() })).rejects.toMatchObject({
      status: 404,
    });
    const third = await importLines([
      { direction: "debit", amountBani: 1_900, purpose: "Comision ian", iban: supplier },
    ]);
    await runMatching(db, worker(), { importId: third.importId });
    expect(await suggestionsOf(third.ids[0]!)).toEqual([]);
    expect(await lineOf(third.ids[0]!)).toBe("unmatched");
  });

  it("the queue lists lines per tab and one line shows its suggestions and decisions", async () => {
    const f = await billedClient("2026-04");
    await approveMonth("2026-04");
    const { importId, ids } = await importLines([
      { amountBani: 100_000, purpose: "Servicii", iban: f.clientIban },
    ]);
    await runMatching(db, worker(), { importId });
    const reader = actor(accountant.userId, "accounting", ["bank.read"]);
    const review = await listBankTransactions(db, reader, { tab: "review" });
    expect(review.rows.find((r) => r.id === ids[0])).toMatchObject({
      status: "suggested",
      rule: "R3",
      clientId: f.clientId,
    });
    expect(review.counts.review).toBeGreaterThan(0);
    const one = await getBankTransaction(db, reader, { id: ids[0]! });
    expect(one.line).not.toHaveProperty("raw");
    expect(one.suggestions).toMatchObject([{ rule: "R3", clientId: f.clientId }]);
    await confirmSuggestion(db, accountant, { suggestionId: one.suggestions[0]!.id });
    const matched = await listBankTransactions(db, reader, { tab: "matched" });
    expect(matched.rows.find((r) => r.id === ids[0])).toMatchObject({ rule: "R3" });
    expect((await getBankTransaction(db, reader, { id: ids[0]! })).matches).toHaveLength(1);
    await expect(getBankTransaction(db, reader, { id: newId() })).rejects.toMatchObject({
      status: 404,
    });
    await expect(listBankTransactions(db, servicing, {})).rejects.toBeInstanceOf(Forbidden);
    await expect(listExpenseRules(db, servicing)).rejects.toBeInstanceOf(Forbidden);
  });

  it("people without bank rights are refused, whatever the input", async () => {
    const id = newId();
    await expect(runMatching(db, servicing, { importId: id })).rejects.toBeInstanceOf(Forbidden);
    await expect(confirmSuggestion(db, servicing, { suggestionId: id })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(rejectSuggestion(db, servicing, { suggestionId: id })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(
      matchManually(db, servicing, { transactionId: id, clientId: id }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      assignCategory(db, servicing, { transactionId: id, categoryId: BANK_FEES }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      reverseMatch(db, servicing, { transactionId: id, reason: "Not allowed here" }),
    ).rejects.toBeInstanceOf(Forbidden);
    // bank.match alone cannot record the billing payment behind a match.
    const matcherOnly = actor(accountant.userId, "accounting", ["bank.match", "register.read"]);
    const { ids } = await importLines([{ amountBani: 100 }]);
    const c = await billedClient("2026-11");
    await expect(
      matchManually(db, matcherOnly, { transactionId: ids[0]!, clientId: c.clientId }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(await lineOf(ids[0]!)).toBe("unmatched");
  });
});
