import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import ExcelJS from "exceljs";
import { Pool } from "pg";

import { demoIdno } from "../../scripts/seed/demo-register";
import { syncCatalog } from "../../src/modules/identity";
import {
  addPayrollLine,
  approvePayroll,
  creditInstallation,
  createEmployee,
  exportPayrollXlsx,
  generatePayroll,
  getPayrollMonth,
  listEmployees,
  listInstallationSuggestions,
  markPayrollPaid,
  removeCredit,
  reopenPayroll,
  setBaseSalary,
  setBonusRate,
  updateEmployee,
  voidPayrollLine,
} from "../../src/modules/payroll";
import {
  advanceStage,
  createFakeCrew,
  createFakePrepayment,
  createProject,
  createTask,
} from "../../src/modules/projects";
import { createBuilding, createClient } from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M8 phase 6 (ADR-061): a payroll month from salaries and credited
 * installations, manual lines, approval, export and payment. Frozen months
 * refuse changes; audit rows carry no amounts, names or IBANs.
 */
const MONTH = "2026-12-01";
const IBAN = "MD24AG000225100013104168";
const ANA_IBAN = "MD11AG000000000000000222";

describeWithDb("payroll", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let projectId: string;
  let installerUserId: string;
  const t0 = new Date("2026-12-13T09:00:00Z");
  const deps = { now: () => t0 };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    const pm = actor(await createUser(db, { role: "projects" }), "projects", PERMISSION_CODES);
    accountant = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "payroll.read",
      "payroll.write",
      "payroll.approve",
      "projects.read",
    ]);
    installerUserId = await createUser(db, { role: "projects" });
    const { id: clientId } = await createClient(db, pm, {
      legalName: "Payroll Client SRL",
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(7901),
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, pm, {
      clientId,
      type: "commercial",
      addressLine: "str. Test 9",
    });
    ({ id: projectId } = await createProject(
      db,
      pm,
      { title: "Lift A", clientId, buildingId },
      deps,
    ));
    await createTask(
      db,
      pm,
      { projectId, stage: "installation", title: "Mount", assigneeId: installerUserId },
      deps,
    );
    for (const from of ["configuration", "ordering", "procurement", "installation"] as const) {
      await advanceStage(
        db,
        pm,
        { id: projectId, from },
        { ...deps, prepayment: createFakePrepayment(), crew: createFakeCrew() },
      );
    }
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const auditAfter = async () =>
    (
      await db.execute<{ after: unknown; before: unknown }>(
        sql`SELECT before, after FROM audit.audit_log WHERE action LIKE 'payroll.%'`,
      )
    ).rows.map((r) => JSON.stringify([r.before, r.after]));

  it("runs a month: salaries, a credited installation, lines, approval, export, paid", async () => {
    const { id: ion } = await createEmployee(db, accountant, {
      name: "Demo: Ion Installer",
      position: "Montator",
      iban: "md24 ag00 0225 1000 1310 4168",
      userId: installerUserId,
      employedFrom: "2025-01-01",
    });
    const { id: ana } = await createEmployee(db, accountant, {
      name: "Demo: Ana Mid-Month",
      employedFrom: "2026-12-16",
    });
    await setBaseSalary(db, accountant, {
      employeeId: ion,
      amountBani: 1_500_000n,
      from: "2025-01-01",
    });
    await setBaseSalary(db, accountant, {
      employeeId: ion,
      amountBani: 1_550_000n,
      from: "2026-12-01",
    });
    await setBaseSalary(db, accountant, {
      employeeId: ana,
      amountBani: 3_100_000n,
      from: "2026-12-16",
    });
    await expect(
      setBaseSalary(db, accountant, { employeeId: ion, amountBani: 1n, from: "2026-11-01" }),
    ).rejects.toMatchObject({ code: "amount_not_latest" });
    await setBonusRate(db, accountant, { amountBani: 250_000n, from: "2026-01-01" });

    const [suggestion] = await listInstallationSuggestions(db, accountant, { month: MONTH });
    expect(suggestion).toMatchObject({
      projectId,
      suggestedEmployeeIds: [ion],
      creditedEmployeeIds: [],
    });
    await creditInstallation(db, accountant, { month: MONTH, projectId, employeeId: ion }, deps);
    await expect(
      creditInstallation(db, accountant, { month: MONTH, projectId, employeeId: ion }),
    ).rejects.toMatchObject({ code: "already_credited" });
    await expect(
      creditInstallation(db, accountant, { month: "2026-11-01", projectId, employeeId: ion }),
    ).rejects.toMatchObject({ code: "installation_not_completed" });
    const { id: later } = await createEmployee(db, accountant, {
      name: "Demo: Starts Later",
      employedFrom: "2027-02-01",
    });
    await expect(
      creditInstallation(db, accountant, { month: MONTH, projectId, employeeId: later }),
    ).rejects.toMatchObject({ code: "employee_not_employed" });

    expect(await generatePayroll(db, accountant, { month: MONTH }, deps)).toMatchObject({
      lines: 3,
      employees: 2,
    });
    await addPayrollLine(db, accountant, {
      month: MONTH,
      employeeId: ion,
      kind: "withholding",
      subkind: "income_tax",
      amountBani: 200_000n,
    });
    const { id: typo } = await addPayrollLine(db, accountant, {
      month: MONTH,
      employeeId: ana,
      kind: "addition",
      amountBani: 99n,
    });
    await voidPayrollLine(db, accountant, { id: typo, reason: "typo" });
    // Regeneration keeps manual lines.
    await generatePayroll(db, accountant, { month: MONTH }, deps);

    let view = await getPayrollMonth(db, accountant, { month: MONTH });
    const byName = (name: string) => view.employees.find((e) => e.name === name)!;
    // Ion: 1 550 000 base + 250 000 bonus - 200 000 tax. Ana: 3 100 000 x 16 / 31 = 1 600 000.
    expect(byName("Demo: Ion Installer")).toMatchObject({
      baseBani: 1_550_000n,
      bonusBani: 250_000n,
      grossBani: 1_800_000n,
      netBani: 1_600_000n,
      iban: IBAN,
    });
    expect(byName("Demo: Ana Mid-Month")).toMatchObject({
      baseBani: 1_600_000n,
      additionsBani: 0n,
      netBani: 1_600_000n,
      warnings: ["NO_IBAN"],
    });
    expect(view.totals.netBani).toBe(3_200_000n);
    expect(view.stale).toBe(false);

    // A salary change after generation makes the month stale until regenerated.
    await setBaseSalary(db, accountant, {
      employeeId: ana,
      amountBani: 3_200_000n,
      from: "2026-12-20",
    });
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    expect(view.stale).toBe(true);
    await expect(
      approvePayroll(db, accountant, { month: MONTH, version: view.record!.version }),
    ).rejects.toMatchObject({ code: "payroll_stale" });
    await generatePayroll(db, accountant, { month: MONTH }, deps);
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    // Ana is paid but has no IBAN: the bank sheet would be incomplete.
    await expect(
      approvePayroll(db, accountant, { month: MONTH, version: view.record!.version }),
    ).rejects.toMatchObject({ code: "missing_iban" });
    await updateEmployee(db, accountant, {
      id: ana,
      version: 1,
      name: "Demo: Ana Mid-Month",
      employedFrom: "2026-12-16",
      iban: ANA_IBAN,
    });
    await generatePayroll(db, accountant, { month: MONTH }, deps);
    view = await getPayrollMonth(db, accountant, { month: MONTH });

    await expect(
      exportPayrollXlsx(db, accountant, {
        month: MONTH,
        sheets: { salaries: "Salarii", bank: "Bancă" },
        headers: { salaries: Array(13).fill("h"), bank: ["n", "i", "s"] },
      }),
    ).rejects.toMatchObject({ code: "payroll_not_approved" });
    await approvePayroll(db, accountant, { month: MONTH, version: view.record!.version }, deps);
    await expect(
      approvePayroll(db, accountant, { month: MONTH, version: view.record!.version }),
    ).rejects.toMatchObject({ code: "stale_payroll_month" });
    await expect(
      addPayrollLine(db, accountant, {
        month: MONTH,
        employeeId: ion,
        kind: "addition",
        amountBani: 1n,
      }),
    ).rejects.toMatchObject({ code: "payroll_month_not_draft" });
    await expect(
      setBaseSalary(db, accountant, { employeeId: ion, amountBani: 1n, from: "2026-12-31" }),
    ).rejects.toMatchObject({ code: "payroll_month_frozen" });

    const bytes = await exportPayrollXlsx(db, accountant, {
      month: MONTH,
      sheets: { salaries: "Salarii", bank: "Bancă" },
      headers: {
        salaries: [
          "Nume",
          "IBAN",
          "B",
          "Bon",
          "Conc",
          "Ad",
          "Ded",
          "Brut",
          "IV",
          "AM",
          "CAS",
          "Alte",
          "Net",
        ],
        bank: ["Nume", "IBAN", "Suma"],
      },
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    const bank = book.getWorksheet("Bancă")!;
    expect(bank.rowCount).toBe(3);
    const ionRow = bank.getRow(3).values as unknown[];
    expect(ionRow.slice(1)).toEqual(["Demo: Ion Installer", IBAN, 16000]);
    const salaries = book.getWorksheet("Salarii")!;
    expect((salaries.getRow(3).values as unknown[]).slice(1)).toEqual([
      "Demo: Ion Installer",
      IBAN,
      15500,
      2500,
      0,
      0,
      0,
      18000,
      2000,
      0,
      0,
      0,
      16000,
    ]);

    // An IBAN edited after approval doesn't redirect the approved month.
    await updateEmployee(db, accountant, {
      id: ion,
      version: 1,
      name: "Demo: Ion Renamed",
      position: "Montator",
      userId: installerUserId,
      employedFrom: "2025-01-01",
      iban: "MD99AG000000000000000999",
    });
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    expect(view.employees.find((e) => e.employeeId === ion)).toMatchObject({
      name: "Demo: Ion Installer",
      iban: IBAN,
    });
    const again = new ExcelJS.Workbook();
    await again.xlsx.load(
      Buffer.from(
        await exportPayrollXlsx(db, accountant, {
          month: MONTH,
          sheets: { salaries: "Salarii", bank: "Bancă" },
          headers: { salaries: Array(13).fill("h"), bank: ["n", "i", "s"] },
        }),
      ) as unknown as ArrayBuffer,
    );
    expect((again.getWorksheet("Bancă")!.getRow(3).values as unknown[]).slice(1)).toEqual([
      "Demo: Ion Installer",
      IBAN,
      16000,
    ]);

    // Reopen with a reason, regenerate (the IBAN changed), approve again, pay; paid is final.
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    await reopenPayroll(db, accountant, {
      month: MONTH,
      version: view.record!.version,
      reason: "Missing leave",
    });
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    expect(view.record).toMatchObject({ status: "draft", reopenCount: 1 });
    expect(view.employees.find((e) => e.employeeId === ion)?.name).toBe("Demo: Ion Renamed");
    await generatePayroll(db, accountant, { month: MONTH }, deps);
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    await approvePayroll(db, accountant, { month: MONTH, version: view.record!.version }, deps);
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    await markPayrollPaid(db, accountant, { month: MONTH, version: view.record!.version }, deps);
    view = await getPayrollMonth(db, accountant, { month: MONTH });
    expect(view.record?.status).toBe("paid");
    await expect(
      reopenPayroll(db, accountant, {
        month: MONTH,
        version: view.record!.version,
        reason: "late",
      }),
    ).rejects.toMatchObject({ code: "payroll_month_not_approved" });
    await expect(removeCredit(db, accountant, { id: view.credits[0]!.id })).rejects.toMatchObject({
      code: "payroll_month_not_draft",
    });

    // No amounts, names or IBANs in any payroll audit row.
    for (const row of await auditAfter()) {
      expect(row).not.toMatch(/Demo:|MD24|MD11|MD99|1550000|15500|1600000|200000/);
    }
  });

  it("refuses approving a negative net and a month never generated", async () => {
    const month = "2027-01-01";
    const [person] = await listEmployees(db, accountant);
    await addPayrollLine(db, accountant, {
      month,
      employeeId: person!.id,
      kind: "withholding",
      subkind: "other",
      amountBani: 99_999_999n,
    });
    let view = await getPayrollMonth(db, accountant, { month });
    await expect(
      approvePayroll(db, accountant, { month, version: view.record!.version }),
    ).rejects.toMatchObject({ code: "payroll_not_generated" });
    await generatePayroll(db, accountant, { month }, deps);
    view = await getPayrollMonth(db, accountant, { month });
    expect(view.blocking).toBe(true);
    await expect(
      approvePayroll(db, accountant, { month, version: view.record!.version }),
    ).rejects.toMatchObject({ code: "negative_net" });
  });

  it("refuses an approval made against a month changed since it was seen", async () => {
    const month = "2027-02-01";
    const [person] = await listEmployees(db, accountant);
    await generatePayroll(db, accountant, { month }, deps);
    const seen = await getPayrollMonth(db, accountant, { month });
    await addPayrollLine(db, accountant, {
      month,
      employeeId: person!.id,
      kind: "addition",
      amountBani: 1_000n,
    });
    await expect(
      approvePayroll(db, accountant, { month, version: seen.record!.version }),
    ).rejects.toMatchObject({ code: "stale_payroll_month" });
  });

  it("keeps employee edits optimistic and their audit free of names", async () => {
    const { id } = await createEmployee(db, accountant, {
      name: "Demo: Edit",
      employedFrom: "2026-01-01",
    });
    await updateEmployee(db, accountant, {
      id,
      version: 1,
      name: "Demo: Edited",
      employedFrom: "2026-01-01",
      iban: IBAN,
    });
    await expect(
      updateEmployee(db, accountant, { id, version: 1, name: "x", employedFrom: "2026-01-01" }),
    ).rejects.toMatchObject({ code: "stale_employee" });
    const { rows } = await db.execute<{ after: { changed: string[] } }>(
      sql`SELECT after FROM audit.audit_log WHERE entity_id = ${id} AND action = 'payroll.employee.update'`,
    );
    expect(rows[0]?.after.changed).toEqual(["name", "iban"]);
  });
});
