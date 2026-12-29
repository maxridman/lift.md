import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  addManualCharge,
  approveStatements,
  changeLineAmount,
  closePeriod,
  contractActsFrom,
  lateBillingMonth,
  createCorrection,
  createVatRule,
  discardDrafts,
  exportInvoicesXml,
  generatePeriod,
  getClientAccount,
  getCloseBlockers,
  getPeriodChecklist,
  getStatement,
  isLockedFrom,
  issueInvoices,
  listMonthStatements,
  listVatRules,
  markInvoicesExported,
  refreshAfterChange,
  removeManualCharge,
  renderStatementPdf,
  reproduceStatements,
  resetLineAmount,
  saveCompanyProfile,
  sendStatementDocuments,
} from "../../src/modules/billing";
import {
  addContact,
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  endCoverage,
  getContract,
  setMonthlyFee,
  setStatementCycle,
  terminateContract,
} from "../../src/modules/register";
import {
  approveSparePart,
  confirmIdlePeriod,
  recordIdlePeriod,
  recordSparePart,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { testIdno } from "../factories/register-import";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * ADR-113: a contract billed by quarter gets one statement, with the quarter's
 * last month, for the three months. Amounts are worked out by hand: fees are
 * chosen to divide evenly by the days of their month (930 lei in a month of 31
 * days is 30 lei a day, 840 lei in February 2027 is 30 lei a day).
 */
describeWithDb("quarterly statements", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const now = () => new Date("2027-04-02T09:00:00Z");
  const deps = {
    periodLock: { isLockedFrom },
    contractActs: { from: contractActsFrom },
    now,
  };
  const reason = "agreed with the client";
  let counter = 0;

  /** All of a client's elevators stand at one address, so on one act (ADR-115). */
  const buildings = new Map<string, string>();
  async function newElevator(clientId: string) {
    let buildingId = buildings.get(clientId);
    if (!buildingId) {
      counter += 1;
      const place = { clientId, type: "commercial" as const, addressLine: `str. Test ${counter}` };
      buildingId = (await createBuilding(db, accountant, place)).id;
      buildings.set(clientId, buildingId);
    }
    return (await createElevator(db, accountant, { buildingId })).id;
  }

  async function attach(contractId: string, elevatorId: string, from: string, fee: number) {
    const { id } = await attachElevatorToContract(
      db,
      accountant,
      { contractId, elevatorId, coverageFrom: from },
      deps,
    );
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: id, fromMonth: from.slice(0, 7), monthlyFeeBani: fee },
      deps,
    );
    return id;
  }

  /** A commercial contract with one elevator per fee, by quarter from January 2027 unless told. */
  async function contractWith(fees: number[], cycle: "month" | "quarter" = "quarter", of?: string) {
    const clientId =
      of ??
      (
        await createClient(db, accountant, {
          legalName: `Client ${newId().slice(-8)}`,
          idno: testIdno(),
          legalAddress: "str. Test 5, Chișinău",
          documentLocale: "ro",
        })
      ).id;
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: "2026-01-01",
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const units: string[] = [];
    const elevators: string[] = [];
    for (const fee of fees) {
      const elevatorId = await newElevator(clientId);
      units.push(await attach(contractId, elevatorId, "2026-01-01", fee));
      elevators.push(elevatorId);
    }
    if (cycle === "quarter") await byQuarter(contractId);
    return { clientId, contractId, units, elevators };
  }

  const byQuarter = (contractId: string, fromMonth = "2027-01") =>
    setStatementCycle(db, accountant, { contractId, cycle: "quarter", fromMonth }, deps);
  const generate = (month: string, ...contractIds: string[]) =>
    generatePeriod(db, accountant, { month, contractIds }, deps);
  async function statementId(contractId: string, month: string): Promise<string | undefined> {
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM billing.statement
       WHERE contract_id = ${contractId} AND period_month = ${`${month}-01`}::date`);
    return rows[0]?.id;
  }
  async function march(contractId: string) {
    await generate("2027-03", contractId);
    return getStatement(db, accountant, {
      statementId: (await statementId(contractId, "2027-03"))!,
    });
  }
  async function stop(elevatorId: string, from: string, until: string, confirm = true) {
    const { id } = await recordIdlePeriod(
      db,
      accountant,
      { elevatorId, from, until, reason: "breakdown" },
      deps,
    );
    if (confirm) await confirmIdlePeriod(db, accountant, { idlePeriodId: id }, deps);
    return id;
  }
  async function part(elevatorId: string, installedOn: string, price: number) {
    const { id } = await recordSparePart(
      db,
      accountant,
      { elevatorId, installedOn, partName: "Relay", quantity: "1" },
      deps,
    );
    await approveSparePart(db, accountant, { sparePartId: id, unitPriceBani: price }, deps);
  }
  const setPeriod = (month: string, status: "review" | "closed") =>
    status === "closed"
      ? db.execute(sql`
          INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
          VALUES (${`${month}-01`}::date, 'closed', now(), ${accountant.userId})
          ON CONFLICT (month) DO UPDATE
             SET status = 'closed', closed_at = now(), closed_by = excluded.closed_by`)
      : db.execute(sql`
          UPDATE billing.billing_period SET status = 'review', closed_at = NULL, closed_by = NULL
           WHERE month = ${`${month}-01`}::date`);

  beforeEach(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    accountant = {
      kind: "user",
      userId: await createUser(db, { role: "accounting" }),
      role: "accounting",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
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

  afterEach(async () => {
    await pool?.end();
    await database?.drop();
  });

  describe("what a quarter bills", () => {
    it("makes nothing in the first two months, says when, and one statement in the last", async () => {
      const q = await contractWith([100_001]);
      const m = await contractWith([50_000], "month");
      for (const month of ["2027-01", "2027-02"]) {
        expect(await generate(month, q.contractId, m.contractId)).toMatchObject({ created: 1 });
        expect(await statementId(q.contractId, month)).toBeUndefined();
        const list = await getPeriodChecklist(db, accountant, { month });
        expect(list.quarterlyLater).toEqual([
          { contractId: q.contractId, number: expect.any(String) },
        ]);
      }
      const s = await march(q.contractId);
      // 3 x 1 000,01 = 3 000,03; VAT once on the sum: 600,006 = 600,01.
      expect(s.current).toMatchObject({
        netBani: 300_003n,
        vatBani: 60_001n,
        totalBani: 360_004n,
      });
      expect(s.lines).toHaveLength(1);
      expect(
        (await getPeriodChecklist(db, accountant, { month: "2027-03" })).quarterlyLater,
      ).toEqual([]);
      // Unchanged inputs: nothing is written, and the stored version recomputes to itself.
      expect(await generate("2027-03", q.contractId)).toMatchObject({ unchanged: 1 });
      expect((await reproduceStatements(db, accountant, { month: "2027-03" })).mismatches).toEqual(
        [],
      );
    });

    it("bills each month by its own stops, fee and covered days", async () => {
      const q = await contractWith([93_000, 93_000]);
      // 1st elevator: stopped 10 of 31 days in January (-300 lei), 840 lei from February.
      await stop(q.elevators[0]!, "2027-01-10", "2027-01-20");
      await setMonthlyFee(
        db,
        accountant,
        { contractUnitId: q.units[0]!, fromMonth: "2027-02", monthlyFeeBani: 84_000 },
        deps,
      );
      // 2nd: gone after 10 January: 10 x 30 lei.
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[1]!, lastDay: "2027-01-10" },
        deps,
      );
      // 3rd: joins on 22 March: 10 x 30 lei.
      const added = await newElevator(q.clientId);
      const { id: unit } = await attachElevatorToContract(
        db,
        accountant,
        { contractId: q.contractId, elevatorId: added, coverageFrom: "2027-03-22" },
        deps,
      );
      await setMonthlyFee(
        db,
        accountant,
        { contractUnitId: unit, fromMonth: "2027-03", monthlyFeeBani: 93_000 },
        deps,
      );
      await part(q.elevators[1]!, "2027-01-05", 7_000);
      const s = await march(q.contractId);
      const net = (sourceId: string) => s.lines.find((l) => l.sourceId === sourceId)?.netBani;
      expect(net(q.units[0]!)).toBe(63_000n + 84_000n + 84_000n);
      expect(net(q.units[1]!)).toBe(30_000n);
      expect(net(unit)).toBe(30_000n);
      expect(s.lines.filter((l) => l.kind === "spare_part").map((l) => l.netBani)).toEqual([
        7_000n,
      ]);
    });

    it("splits an elevator moved to a monthly contract, billing each part once", async () => {
      const q = await contractWith([93_000]);
      const m = await contractWith([], "month");
      const moved = q.elevators[0]!;
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[0]!, lastDay: "2027-01-31" },
        deps,
      );
      await attach(m.contractId, moved, "2027-02-01", 84_000);
      await part(moved, "2027-01-20", 1_000);
      await part(moved, "2027-02-20", 2_000);
      await part(moved, "2027-03-20", 4_000);
      const net = async (contractId: string, month: string) => {
        await generate(month, contractId);
        const id = await statementId(contractId, month);
        if (!id) return null;
        return (await getStatement(db, accountant, { statementId: id })).current.netBani;
      };
      expect(await net(m.contractId, "2027-02")).toBe(86_000n);
      expect(await net(q.contractId, "2027-03")).toBe(94_000n);
      expect(await net(m.contractId, "2027-03")).toBe(88_000n);
    });

    it("bills a part approved after January closed, for an elevator that left in January", async () => {
      const q = await contractWith([93_000]);
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[0]!, lastDay: "2027-01-31" },
        deps,
      );
      await setPeriod("2027-01", "closed");
      // Recorded and approved in February: bills there, where no contract holds the elevator.
      const february = { ...deps, now: () => new Date("2027-02-10T09:00:00Z") };
      const { id } = await recordSparePart(
        db,
        accountant,
        {
          elevatorId: q.elevators[0]!,
          installedOn: "2027-01-20",
          partName: "Relay",
          quantity: "1",
        },
        february,
      );
      expect(
        await approveSparePart(db, accountant, { sparePartId: id, unitPriceBani: 5_000 }, february),
      ).toEqual({ billInMonth: "2027-02-01" });
      expect((await march(q.contractId)).current.netBani).toBe(98_000n);
    });

    it("bills a January part approved in April on March's open statement, not in June", async () => {
      const q = await contractWith([93_000]);
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[0]!, lastDay: "2027-01-31" },
        deps,
      );
      await generate("2027-03", q.contractId);
      await setPeriod("2027-01", "closed");
      await createVatRule(db, accountant, {
        buildingType: "commercial",
        lineKind: "spare_part",
        treatment: "standard",
        rateBp: 2_000,
        legalBasis: "test",
        effectiveFrom: "2027-02-01",
      });
      const april = { ...deps, periodLock: { isLockedFrom, lateBillingMonth } };
      const approve = async () => {
        const { id } = await recordSparePart(
          db,
          accountant,
          {
            elevatorId: q.elevators[0]!,
            installedOn: "2027-01-20",
            partName: "Relay",
            quantity: "1",
          },
          april,
        );
        return approveSparePart(db, accountant, { sparePartId: id, unitPriceBani: 5_000 }, april);
      };
      expect(await approve()).toEqual({ billInMonth: "2027-03-01" });
      const s = await march(q.contractId);
      expect(s.current.netBani).toBe(98_000n);
      // Once March is approved, a later part waits for the current month as for any contract.
      const done = await approveStatements(
        db,
        accountant,
        { month: "2027-03", statementIds: [s.id] },
        deps,
      );
      expect(done).toMatchObject({ refused: [], approved: [{ statementId: s.id }] });
      expect(await approve()).toEqual({ billInMonth: "2027-04-01" });
    });

    it("bills a late January part on the quarter also in February, when the elevator moved to a monthly contract", async () => {
      const q = await contractWith([93_000]);
      const m = await contractWith([], "month");
      const moved = q.elevators[0]!;
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[0]!, lastDay: "2027-01-31" },
        deps,
      );
      await attach(m.contractId, moved, "2027-02-01", 84_000);
      await setPeriod("2027-01", "closed");
      const february = {
        now: () => new Date("2027-02-05T09:00:00Z"),
        periodLock: { isLockedFrom, lateBillingMonth },
      };
      const { id } = await recordSparePart(
        db,
        accountant,
        { elevatorId: moved, installedOn: "2027-01-28", partName: "Relay", quantity: "1" },
        february,
      );
      expect(
        await approveSparePart(db, accountant, { sparePartId: id, unitPriceBani: 5_000 }, february),
      ).toEqual({ billInMonth: "2027-03-01" });
      const net = async (contractId: string, month: string) => {
        await generate(month, contractId);
        const statement = (await statementId(contractId, month))!;
        return (await getStatement(db, accountant, { statementId: statement })).current.netBani;
      };
      expect(await net(m.contractId, "2027-02")).toBe(84_000n);
      expect(await net(q.contractId, "2027-03")).toBe(98_000n);
      expect(await net(m.contractId, "2027-03")).toBe(84_000n);
    });

    it("takes the VAT rule in force on the quarter's last day, for the whole quarter", async () => {
      const q = await contractWith([100_000]);
      const rule = (await listVatRules(db, accountant)).find(
        (r) => r.buildingType === "commercial" && r.lineKind === "service_fee" && r.until === null,
      )!;
      await createVatRule(db, accountant, {
        buildingType: "commercial",
        lineKind: "service_fee",
        treatment: "standard",
        rateBp: rule.rateBp / 2,
        legalBasis: "test",
        effectiveFrom: "2027-03-01",
      });
      const s = await march(q.contractId);
      expect(s.current.vatBani).toBe((300_000n * BigInt(rule.rateBp / 2)) / 10_000n);
    });

    it("bills a contract that ended in February in March, also as a correction", async () => {
      const q = await contractWith([84_000]);
      const first = await march(q.contractId);
      expect(first.current.netBani).toBe(252_000n);
      await approveStatements(db, accountant, { month: "2027-03", statementIds: [first.id] }, deps);
      await terminateContract(
        db,
        accountant,
        { contractId: q.contractId, lastDay: "2027-02-14", reason },
        deps,
      );
      await refreshAfterChange(db, accountant, {
        contractId: q.contractId,
        fromMonth: "2027-02-14",
      });
      expect((await march(q.contractId)).inputsStale).toBe(true);
      await createCorrection(db, accountant, { statementId: first.id, reason }, deps);
      const corrected = await getStatement(db, accountant, { statementId: first.id });
      expect(corrected.current).toMatchObject({ status: "draft", netBani: 126_000n });
    });
  });

  describe("closing and approving", () => {
    it("holds back only the contract with an undecided stop in January", async () => {
      const q = await contractWith([100_000]);
      const other = await contractWith([100_000]);
      await generate("2027-03", q.contractId, other.contractId);
      const id = await stop(q.elevators[0]!, "2027-01-10", "2027-01-20", false);
      const result = await approveStatements(db, accountant, { month: "2027-03" }, deps);
      expect(result.approved.map((a) => a.statementId)).toEqual([
        await statementId(other.contractId, "2027-03"),
      ]);
      expect(result.refused).toEqual([
        { statementId: await statementId(q.contractId, "2027-03"), reason: "open_items" },
      ]);
      await confirmIdlePeriod(db, accountant, { idlePeriodId: id }, deps);
      await generate("2027-03", q.contractId);
      expect(
        (await approveStatements(db, accountant, { month: "2027-03" }, deps)).approved,
      ).toHaveLength(1);
    });

    it("names each act's months on one invoice of a client with both kinds", async () => {
      const q = await contractWith([100_000]);
      const m = await contractWith([50_000], "month", q.clientId);
      await generate("2027-03", q.contractId, m.contractId);
      const { approved, invoices } = await approveStatements(
        db,
        accountant,
        { month: "2027-03" },
        deps,
      );
      expect(approved).toHaveLength(2);
      expect(invoices).toBe(1);
      const { rows } = await db.execute<{ description: string; net: string }>(sql`
        SELECT l.description, l.net_bani::text AS net FROM billing.invoice_line l
         ORDER BY l.net_bani`);
      expect(rows[0]).toMatchObject({ net: "50000" });
      expect(rows[0]!.description).toContain("Martie 2027");
      expect(rows[1]).toMatchObject({ net: "300000" });
      expect(rows[1]!.description).toContain("Ianuarie – martie 2027");
    });

    it("names the quarter in the PDF, the client's email and account, and compares with the quarter before", async () => {
      const q = await contractWith([100_000]);
      const m = await contractWith([50_000], "month");
      const id = (await march(q.contractId)).id;
      await generate("2027-03", m.contractId);
      await approveStatements(db, accountant, { month: "2027-03", statementIds: [id] }, deps);

      const { rows: live } = await db.execute<{ version: string; invoice: string }>(sql`
        SELECT x.statement_version_id AS version, x.invoice_id AS invoice
          FROM billing.invoice_statement x JOIN billing.statement s ON s.live_version_id = x.statement_version_id
         WHERE s.id = ${id}`);
      let html = "";
      const renderer = {
        render: async (page: string) => {
          html = page;
          return new TextEncoder().encode("%PDF-1.7\n%%EOF");
        },
      };
      await renderStatementPdf(
        db,
        accountant,
        { storage: createFakeStorage(), renderer },
        { versionId: live[0]!.version },
      );
      expect(html).toContain("În lunile ianuarie, februarie, martie 2027");
      expect(html).toContain("Total pe trimestru");

      await issueInvoices(db, accountant, { month: "2027-03" }, deps);
      const { xml } = await exportInvoicesXml(db, accountant, { month: "2027-03" });
      expect(xml).toContain("Ianuarie – martie 2027");
      await markInvoicesExported(
        db,
        accountant,
        { month: "2027-03", invoiceIds: [live[0]!.invoice] },
        deps,
      );
      await addContact(db, accountant, {
        clientId: q.clientId,
        fullName: "Ana Contabil",
        email: "ana@example.test",
        receivesDocuments: true,
      });
      await sendStatementDocuments(db, accountant, { statementId: id });
      const { rows: mail } = await db.execute<{ period: unknown }>(sql`
        SELECT data->'period' AS period FROM notifications.delivery WHERE template = 'billing.documents'`);
      expect(mail).toEqual([{ period: { kind: "month", month: "2027-03", fromMonth: "2027-01" } }]);

      const account = await getClientAccount(db, accountant, { clientId: q.clientId }, deps);
      expect(account.statements).toMatchObject([{ id, quarterly: true }]);

      // June compares with March, a monthly contract's April with March.
      await generate("2027-06", q.contractId);
      await generate("2027-04", m.contractId);
      const total = (r: { quarterly: boolean; previousTotalBani: bigint | null }) => [
        r.quarterly,
        r.previousTotalBani,
      ];
      const list = (month: string) => listMonthStatements(db, accountant, { month });
      expect((await list("2027-06")).map(total)).toEqual([[true, 360_000n]]);
      expect((await list("2027-04")).map(total)).toEqual([[false, 60_000n]]);
      expect((await list("2027-03")).map(total)).toEqual(
        expect.arrayContaining([
          [true, null],
          [false, null],
        ]),
      );
    });

    it("keeps January open while a quarterly contract has a stop or part to decide in it", async () => {
      const q = await contractWith([100_000]);
      const id = await stop(q.elevators[0]!, "2027-01-10", "2027-01-20", false);
      const undecided = async () =>
        (await getCloseBlockers(db, accountant, { month: "2027-01" })).undecided;
      expect(await undecided()).toEqual([{ contractId: q.contractId, number: expect.any(String) }]);
      await confirmIdlePeriod(db, accountant, { idlePeriodId: id }, deps);
      expect(await undecided()).toEqual([]);
      const { id: requested } = await recordSparePart(
        db,
        accountant,
        {
          elevatorId: q.elevators[0]!,
          installedOn: "2027-01-12",
          partName: "Relay",
          quantity: "1",
        },
        deps,
      );
      expect(await undecided()).toHaveLength(1);
      await approveSparePart(db, accountant, { sparePartId: requested, unitPriceBani: 1 }, deps);
      expect(await undecided()).toEqual([]);
    });

    it("keeps a month open while a due contract has no statement", async () => {
      const q = await contractWith([100_000]);
      const m = await contractWith([50_000], "month");
      const blockers = (month: string) => getCloseBlockers(db, accountant, { month });
      await generate("2027-01", q.contractId);
      expect((await blockers("2027-01")).notBilled.map((c) => c.contractId)).toEqual([
        m.contractId,
      ]);
      await expect(closePeriod(db, accountant, { month: "2027-01" }, deps)).rejects.toMatchObject({
        code: "period_not_closable",
      });
      await generatePeriod(db, accountant, { month: "2027-03", contractIds: [m.contractId] }, deps);
      expect((await blockers("2027-03")).notBilled.map((c) => c.contractId)).toEqual([
        q.contractId,
      ]);
    });
  });

  describe("changing a quarter's draft", () => {
    it("takes an amount by hand for the quarter, not a new monthly fee, and a line for an elevator gone since", async () => {
      const q = await contractWith([100_000, 100_000]);
      await endCoverage(
        db,
        accountant,
        { contractUnitId: q.units[1]!, lastDay: "2027-01-31" },
        deps,
      );
      const { id } = await march(q.contractId);
      const change = { statementId: id, contractUnitId: q.units[1]!, amountBani: 80_000, reason };
      await expect(
        changeLineAmount(db, accountant, { ...change, scope: "onward" }, deps),
      ).rejects.toMatchObject({ code: "quarterly_statement" });
      await changeLineAmount(db, accountant, { ...change, scope: "month" }, deps);
      const read = async () =>
        (await getStatement(db, accountant, { statementId: id })).current.netBani;
      expect(await read()).toBe(380_000n);
      await resetLineAmount(db, accountant, change, deps);
      expect(await read()).toBe(400_000n);

      const { chargeId } = await addManualCharge(
        db,
        accountant,
        {
          statementId: id,
          elevatorId: q.elevators[1]!,
          description: "Extra work",
          quantity: "1",
          unit: "buc",
          unitPriceBani: 10_000,
          reason,
        },
        deps,
      );
      expect((await march(q.contractId)).current.netBani).toBe(410_000n);
      await removeManualCharge(db, accountant, { chargeId, reason }, deps);
      expect((await march(q.contractId)).current.netBani).toBe(400_000n);
    });

    it("deletes the draft and makes it again", async () => {
      const q = await contractWith([100_000]);
      const { id } = await march(q.contractId);
      await discardDrafts(db, accountant, { month: "2027-03", statementIds: [id], reason }, deps);
      expect((await march(q.contractId)).current).toMatchObject({
        status: "draft",
        netBani: 300_000n,
      });
    });
  });

  describe("the setting on the contract", () => {
    const set = (contractId: string, cycle: "month" | "quarter", fromMonth: string) =>
      setStatementCycle(db, accountant, { contractId, cycle, fromMonth }, deps);
    const periods = async (contractId: string) =>
      (await getContract(db, accountant, contractId)).quarterlyPeriods;

    it("runs from a quarter's start until changed, with an audit row and an event", async () => {
      const { contractId } = await contractWith([1_000], "month");
      expect(await periods(contractId)).toEqual([]);
      await set(contractId, "quarter", "2027-04");
      expect(await periods(contractId)).toEqual([{ from: "2027-04-01", until: null }]);
      // Earlier start: the period not yet begun is replaced.
      await set(contractId, "quarter", "2027-01");
      expect(await periods(contractId)).toEqual([{ from: "2027-01-01", until: null }]);
      await set(contractId, "month", "2027-10");
      expect(await periods(contractId)).toEqual([{ from: "2027-01-01", until: "2027-09-30" }]);
      // Back to quarters right where it stopped: one period again.
      await set(contractId, "quarter", "2027-10");
      expect(await periods(contractId)).toEqual([{ from: "2027-01-01", until: null }]);
      await set(contractId, "quarter", "2027-07");
      await set(contractId, "month", "2027-01");
      expect(await periods(contractId)).toEqual([]);
      const count = async (query: ReturnType<typeof sql>) =>
        Number((await db.execute<{ n: string }>(query)).rows[0]!.n);
      // The call that changed nothing wrote nothing.
      expect(
        await count(sql`SELECT count(*) AS n FROM audit.audit_log
          WHERE entity_id = ${contractId} AND action = 'register.contract.statement_cycle'`),
      ).toBe(5);
      expect(
        await count(sql`SELECT count(*) AS n FROM platform.outbox
          WHERE aggregate_id = ${contractId} AND event_type = 'register.contract.cycle_changed.v1'`),
      ).toBe(5);
    });

    it("refuses a start inside a quarter, missing rights, and a closed month", async () => {
      const { contractId } = await contractWith([1_000], "month");
      await expect(set(contractId, "quarter", "2027-02")).rejects.toBeTruthy();
      await expect(
        setStatementCycle(
          db,
          { ...accountant, permissions: new Set(["register.read"]) },
          { contractId, cycle: "quarter", fromMonth: "2027-01" },
          deps,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
      await setPeriod("2027-01", "closed");
      await expect(set(contractId, "quarter", "2027-01")).rejects.toMatchObject({
        code: "period_locked",
      });
      expect(await periods(contractId)).toEqual([]);
    });

    it("refuses over an approved statement or lines by hand, and drops drafts already made", async () => {
      const { contractId } = await contractWith([1_000], "month");
      await generate("2027-01", contractId);
      const id = (await statementId(contractId, "2027-01"))!;
      const { chargeId } = await addManualCharge(
        db,
        accountant,
        {
          statementId: id,
          elevatorId: (await getContract(db, accountant, contractId)).units[0]!.elevatorId,
          description: "Extra work",
          quantity: "1",
          unit: "buc",
          unitPriceBani: 10_000,
          reason,
        },
        deps,
      );
      await expect(set(contractId, "quarter", "2027-01")).rejects.toMatchObject({
        code: "quarter_has_manual_lines",
        errors: [{ path: "2027-01", code: "quarter_has_manual_lines" }],
      });
      await removeManualCharge(db, accountant, { chargeId, reason }, deps);

      await set(contractId, "quarter", "2027-01");
      await refreshAfterChange(db, accountant, { contractId, fromMonth: "2027-01-01" });
      expect((await getStatement(db, accountant, { statementId: id })).needsRegeneration).toBe(
        true,
      );
      expect(await generate("2027-01", contractId)).toMatchObject({ cancelled: 1, created: 0 });

      await set(contractId, "month", "2027-01");
      await generate("2027-01", contractId);
      await approveStatements(db, accountant, { month: "2027-01", statementIds: [id] }, deps);
      await expect(set(contractId, "quarter", "2027-01")).rejects.toMatchObject({
        code: "quarter_already_billed",
      });
      await set(contractId, "quarter", "2027-04");
    });

    it("keeps two periods of one contract apart in the database, on whole quarters", async () => {
      const { contractId } = await contractWith([1_000]);
      const insert = (range: string) =>
        db.execute(sql`
          INSERT INTO register.contract_quarterly (id, contract_id, effective, created_at, created_by)
          VALUES (${newId()}, ${contractId}, ${range}::daterange, now(), ${accountant.userId})`);
      await expect(insert("[2027-04-01,2027-07-01)")).rejects.toMatchObject({
        cause: { constraint: "contract_quarterly_no_overlap" },
      });
      for (const range of ["[2026-02-01,2026-07-01)", "[2026-01-01,2026-03-01)"]) {
        await expect(insert(range)).rejects.toMatchObject({
          cause: { constraint: "contract_quarterly_effective_ck" },
        });
      }
    });
  });
});
