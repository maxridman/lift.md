import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { toDecimalLei } from "@/platform/money";
import { Conflict, NotFound } from "@/platform/problem";
import { writeWorkbook } from "@/platform/spreadsheet";

import { READ } from "./employees";
import { getPayrollMonth } from "./months";

/**
 * An approved or paid payroll month as XLSX (ADR-061): sheet one for 1C
 * (one row per employee: amounts by kind, withholdings by subkind, gross,
 * net), sheet two for the bank (name, IBAN, net, people with a positive net
 * only). Amounts in lei. Titles come from the caller's locale. The export is
 * audited (who took salaries out of the platform, and when).
 */
/** Excel refuses these characters in a sheet name. */
const sheetName = z
  .string()
  .min(1)
  .max(31)
  .regex(/^[^[\]:*?/\\]+$/);

const exportSchema = z.object({
  month: z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])-01$/),
  sheets: z.object({ salaries: sheetName, bank: sheetName }),
  headers: z.object({
    salaries: z.array(z.string().max(60)).length(13),
    bank: z.array(z.string().max(60)).length(3),
  }),
});

export async function exportPayrollXlsx(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof exportSchema>,
): Promise<Uint8Array> {
  authorize(ctx, READ);
  const data = exportSchema.parse(input);
  // One snapshot: a reopen committed meanwhile can't mix into the file.
  const view = await db.transaction((tx) => getPayrollMonth(tx, ctx, { month: data.month }), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  if (!view.record) throw new NotFound();
  if (view.record.status === "draft") throw new Conflict("payroll_not_approved");
  const lei = (v: bigint) => Number(toDecimalLei(v));
  const withheld = (employeeId: string, subkind: string) =>
    view.lines
      .filter(
        (l) =>
          l.employeeId === employeeId &&
          l.voidedAt === null &&
          l.kind === "withholding" &&
          l.subkind === subkind,
      )
      .reduce((total, l) => total + l.amountBani, 0n);
  const book = await writeWorkbook([
    {
      name: data.sheets.salaries,
      header: data.headers.salaries,
      rows: view.employees.map((e) => [
        e.name,
        e.iban ?? "",
        lei(e.baseBani),
        lei(e.bonusBani),
        lei(e.leaveBani),
        lei(e.additionsBani),
        lei(e.deductionsBani),
        lei(e.grossBani),
        lei(withheld(e.employeeId, "income_tax")),
        lei(withheld(e.employeeId, "health_insurance")),
        lei(withheld(e.employeeId, "social_insurance")),
        lei(withheld(e.employeeId, "other")),
        lei(e.netBani),
      ]),
    },
    {
      name: data.sheets.bank,
      header: data.headers.bank,
      rows: view.employees
        .filter((e) => e.netBani > 0n)
        .map((e) => [e.name, e.iban ?? "", lei(e.netBani)]),
    },
  ]);
  await db.transaction(async (tx) => {
    await recordAudit(tx, ctx, {
      action: "payroll.month.export",
      entityType: "payroll_month",
      entityId: data.month,
      before: null,
      after: { employees: view.employees.length, status: view.record!.status },
    });
  });
  return book;
}
