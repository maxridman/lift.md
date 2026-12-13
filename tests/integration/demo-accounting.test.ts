import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoEmployeeIban, seedDemoAccounting } from "../../scripts/seed/demo-accounting";
import { demoIdno } from "../../scripts/seed/demo-register";
import { seedDemoSales } from "../../scripts/seed/demo-sales";
import { vatPolicy } from "../../src/composition";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { syncCatalog } from "../../src/modules/identity";
import { getPayrollMonth, listEmployees } from "../../src/modules/payroll";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { listMilestones } from "../../src/modules/sales";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { isValidIban } from "../../src/platform/iban";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M8 phase 8: demo accounting (document contacts, a due milestone, payroll)
 * loads through the real services, once; payroll audit rows stay free of
 * amounts, names and IBANs.
 */
describeWithDb("demo accounting seed", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const now = new Date("2026-12-13T09:00:00Z");

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    for (let i = 0; i < 5; i++) {
      const { id: clientId } = await createClient(db, admin, {
        legalName: `Demo Accounting Client ${i} SRL`,
        legalAddress: "str. Demo 1, Chișinău",
        idno: demoIdno(8600 + i),
        documentLocale: "ro",
      });
      const { id: buildingId } = await createBuilding(db, admin, {
        clientId,
        type: "residential",
        addressLine: `str. Demo ${i}`,
      });
      await createElevator(db, admin, { buildingId, entrance: "1" });
    }
    await seedDemoSales(db, admin, { storage: createFakeStorage(), vat: vatPolicy }, now);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const counts = async () =>
    (
      await db.execute<Record<string, string>>(
        sql`SELECT
              (SELECT count(*) FROM audit.audit_log)::text AS audit,
              (SELECT count(*) FROM platform.outbox)::text AS outbox,
              (SELECT count(*) FROM platform.processed_event)::text AS processed,
              (SELECT count(*) FROM register.client_contact)::text AS contacts,
              (SELECT count(*) FROM payroll.employee)::text AS employees,
              (SELECT count(*) FROM payroll.base_salary)::text AS salaries,
              (SELECT count(*) FROM payroll.bonus_rate)::text AS rates,
              (SELECT count(*) FROM payroll.payroll_month)::text AS months,
              (SELECT count(*) FROM payroll.payroll_line)::text AS lines`,
      )
    ).rows[0]!;

  it("adds contacts, a due milestone, five employees and a draft month, once", async () => {
    const first = await seedDemoAccounting(db, admin, now);
    expect(first).toMatchObject({
      skipped: false,
      contacts: 2,
      milestonesDue: 1,
      employees: 5,
      bonusRates: 1,
      month: "2026-11-01",
    });

    const before = await counts();
    const second = await seedDemoAccounting(db, admin, now);
    expect(second).toEqual({
      skipped: true,
      contacts: 0,
      milestonesDue: 0,
      employees: 0,
      bonusRates: 0,
      month: "2026-11-01",
      payrollFrozen: false,
      lines: 0,
    });
    expect(await counts()).toEqual(before);

    const recipients = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM register.client_contact
          WHERE receives_documents AND full_name LIKE 'Demo:%' AND email IS NOT NULL`,
    );
    expect(recipients.rows[0]!.n).toBe("2");

    const milestones = await listMilestones(db, admin, { today: "2026-12-13" });
    const ready = milestones.filter(
      (m) => m.due && m.registerContractId !== null && m.statementId === null,
    );
    expect(ready).toHaveLength(1);

    const employees = await listEmployees(db, admin);
    expect(employees).toHaveLength(5);
    expect(employees.every((e) => e.name.startsWith("Demo:"))).toBe(true);
    const ibans = employees.flatMap((e) => (e.iban ? [e.iban] : []));
    expect(ibans).toHaveLength(4);
    for (const iban of ibans) {
      expect(iban).toMatch(/^MD[0-9]{2}[A-Z0-9]{20}$/);
      expect(isValidIban(iban)).toBe(true);
    }
    expect(employees.some((e) => e.employedFrom === "2026-11-16")).toBe(true);

    const month = await getPayrollMonth(db, admin, { month: "2026-11-01" });
    expect(month.record?.status).toBe("draft");
    expect(month.stale).toBe(false);
    const live = month.lines.filter((l) => l.voidedAt === null);
    expect(live.length).toBe(first.lines);
    expect(live.some((l) => l.kind === "leave" && !l.computed)).toBe(true);
    expect(live.some((l) => l.kind === "withholding" && !l.computed)).toBe(true);
    expect(month.employees).toHaveLength(5);
    expect(month.totals.netBani).toBeGreaterThan(0n);

    // Payroll audit rows: ids, dates, kinds and counts only.
    const audit = (
      await db.execute<{ row: string }>(
        sql`SELECT coalesce(before::text, '') || ' ' || coalesce(after::text, '') AS row
            FROM audit.audit_log
            WHERE action LIKE 'payroll.%'`,
      )
    ).rows.map((r) => r.row);
    expect(audit.length).toBeGreaterThan(10);
    const secrets = [
      ...employees.map((e) => e.name),
      ...employees.map((e) => e.name.replace("Demo: ", "")),
      ...[1, 2, 3, 5].map(demoEmployeeIban),
      "DEMO000",
    ];
    const amounts = live.map((l) => l.amountBani.toString());
    for (const row of audit) {
      for (const s of secrets) expect(row).not.toContain(s);
      for (const a of amounts) expect(row).not.toMatch(new RegExp(`\\b${a}\\b`));
    }
    // No other audit row carries an employee's name or IBAN either.
    const all = (
      await db.execute<{ row: string }>(
        sql`SELECT coalesce(before::text, '') || ' ' || coalesce(after::text, '') AS row
            FROM audit.audit_log`,
      )
    ).rows.map((r) => r.row);
    for (const row of all) {
      for (const s of secrets) expect(row).not.toContain(s);
    }
  });
});
