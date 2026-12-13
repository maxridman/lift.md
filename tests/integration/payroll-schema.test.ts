import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { newId } from "../../src/platform/ids";
import { createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Migration 0051 (ADR-061): the payroll schema's own guards. Approved and paid
 * months are frozen, manual lines are voided and never deleted, computed lines
 * of a draft month may be deleted, salaries never overlap.
 */
describeWithDb("payroll schema guards", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let userId: string;
  let employeeId: string;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    userId = await createUserRow(db, { role: "accounting" });
    employeeId = newId();
    await db.execute(sql`INSERT INTO payroll.employee
        (id, name, employed_from, created_by, updated_by)
      VALUES (${employeeId}, 'Demo: Ion', '2027-01-01', ${userId}, ${userId})`);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const state = async (query: ReturnType<typeof sql>): Promise<string | undefined> => {
    try {
      await db.execute(query);
      return undefined;
    } catch (error) {
      return (error as { cause?: { code?: string } }).cause?.code;
    }
  };

  const line = (month: string, kind: string, computed: boolean, id = newId()) =>
    sql`INSERT INTO payroll.payroll_line
          (id, month, employee_id, kind, amount_bani, quantity, computed, created_by)
        VALUES (${id}, ${month}, ${employeeId}, ${kind}, 100000,
                ${kind === "bonus" ? 1 : null}, ${computed}, ${userId})`;

  it("refuses overlapping base salaries for one employee", async () => {
    await db.execute(sql`INSERT INTO payroll.base_salary (id, employee_id, amount_bani, effective, created_by)
      VALUES (${newId()}, ${employeeId}, 1500000, '[2027-01-01,2027-07-01)', ${userId})`);
    expect(
      await state(sql`INSERT INTO payroll.base_salary (id, employee_id, amount_bani, effective, created_by)
        VALUES (${newId()}, ${employeeId}, 1600000, '[2027-06-01,)', ${userId})`),
    ).toBe("23P01");
  });

  it("checks line shapes: withholdings have a subkind, only base and bonus are computed", async () => {
    await db.execute(
      sql`INSERT INTO payroll.payroll_month (month, created_by) VALUES ('2027-01-01', ${userId})`,
    );
    expect(await state(line("2027-01-01", "addition", true))).toBe("23514");
    expect(await state(line("2027-01-01", "withholding", false))).toBe("23514");
    expect(await state(line("2027-01-01", "base", false))).toBe("23514");
  });

  it("freezes approved and paid months, voids manual lines and deletes computed ones", async () => {
    const month = "2027-02-01";
    const manual = newId();
    const computed = newId();
    await db.execute(
      sql`INSERT INTO payroll.payroll_month (month, created_by) VALUES (${month}, ${userId})`,
    );
    await db.execute(line(month, "addition", false, manual));
    await db.execute(line(month, "base", true, computed));

    // Draft: a manual line can't be deleted or edited, only voided once.
    expect(await state(sql`DELETE FROM payroll.payroll_line WHERE id = ${manual}`)).toBe("23514");
    expect(
      await state(sql`UPDATE payroll.payroll_line SET amount_bani = 5 WHERE id = ${manual}`),
    ).toBe("23514");
    await db.execute(sql`UPDATE payroll.payroll_line
      SET voided_at = now(), voided_by = ${userId}, void_reason = 'typo' WHERE id = ${manual}`);
    expect(
      await state(sql`UPDATE payroll.payroll_line SET void_reason = 'again' WHERE id = ${manual}`),
    ).toBe("23514");
    await db.execute(sql`DELETE FROM payroll.payroll_line WHERE id = ${computed}`);

    // Approve (needs a generation), then nothing changes.
    expect(
      await state(sql`UPDATE payroll.payroll_month
        SET status = 'approved', approved_at = now(), approved_by = ${userId} WHERE month = ${month}`),
    ).toBe("23514");
    await db.execute(sql`UPDATE payroll.payroll_month
      SET inputs_hash = 'h', generated_at = now(), generated_by = ${userId} WHERE month = ${month}`);
    await db.execute(sql`UPDATE payroll.payroll_month
      SET status = 'approved', approved_at = now(), approved_by = ${userId} WHERE month = ${month}`);
    expect(await state(line(month, "deduction", false))).toBe("23514");
    expect(
      await state(sql`UPDATE payroll.payroll_month SET inputs_hash = 'x' WHERE month = ${month}`),
    ).toBe("23514");

    // A reopen counts; then approve again and pay; paid is final.
    expect(
      await state(sql`UPDATE payroll.payroll_month
        SET status = 'draft', approved_at = NULL, approved_by = NULL WHERE month = ${month}`),
    ).toBe("23514");
    await db.execute(sql`UPDATE payroll.payroll_month
      SET status = 'draft', approved_at = NULL, approved_by = NULL, reopen_count = 1
      WHERE month = ${month}`);
    await db.execute(sql`UPDATE payroll.payroll_month
      SET status = 'approved', approved_at = now(), approved_by = ${userId} WHERE month = ${month}`);
    await db.execute(sql`UPDATE payroll.payroll_month
      SET status = 'paid', paid_at = now(), paid_by = ${userId} WHERE month = ${month}`);
    expect(
      await state(sql`UPDATE payroll.payroll_month
        SET status = 'draft', paid_at = NULL, paid_by = NULL, approved_at = NULL,
            approved_by = NULL, reopen_count = 2 WHERE month = ${month}`),
    ).toBe("23514");
    expect(await state(sql`DELETE FROM payroll.payroll_line WHERE month = ${month}`)).toBe("23514");
  });
});
