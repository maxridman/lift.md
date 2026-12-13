import { getTranslations } from "next-intl/server";

import { apiRoute } from "@/modules/identity";
import { exportPayrollXlsx } from "@/modules/payroll";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { ValidationFailed } from "@/platform/problem";

export const dynamic = "force-dynamic";

const LOCALES = ["ro", "ru", "en"] as const;
/** Sheet one, for 1C: one row per employee (the order exportPayrollXlsx writes). */
const SALARY_COLUMNS = [
  "name",
  "iban",
  "base",
  "bonus",
  "leave",
  "additions",
  "deductions",
  "gross",
  "incomeTax",
  "healthInsurance",
  "socialInsurance",
  "otherWithholdings",
  "net",
] as const;
/** Sheet two, for the bank: who gets how much. */
const BANK_COLUMNS = ["name", "iban", "net"] as const;

/**
 * GET /api/v1/payroll/{YYYY-MM}/export.xlsx?locale=ro (payroll.read, ADR-061):
 * an approved or paid month as XLSX, a sheet for 1C and a sheet for the bank,
 * titled in the asked language. The service refuses a draft month and audits
 * the export.
 */
export function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
): Promise<Response> {
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const { month } = await params;
      const asked = new URL(req.url).searchParams.get("locale");
      const locale = LOCALES.find((l) => l === asked) ?? "ro";
      const t = await getTranslations({ locale, namespace: "payroll.export" });
      // Refused here (422), so only a checked month reaches the service and the filename.
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        throw new ValidationFailed([{ path: "month", code: "invalid_month" }]);
      }
      const first = `${month}-01`;
      const bytes = await exportPayrollXlsx(getDb(), ctx, {
        month: first,
        sheets: { salaries: t("salariesSheet"), bank: t("bankSheet") },
        headers: {
          salaries: SALARY_COLUMNS.map((c) => t(`columns.${c}`)),
          bank: BANK_COLUMNS.map((c) => t(`columns.${c}`)),
        },
      });
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="payroll-${month}.xlsx"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "payroll.export",
  );
}
