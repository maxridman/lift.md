import { getTranslations } from "next-intl/server";

import { exportPeriodComparisonXlsx } from "@/modules/billing";
import { apiRoute } from "@/modules/identity";
import { describeClients } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

const LOCALES = ["ro", "ru", "en"] as const;
const COLUMNS = [
  "client",
  "contract",
  "statement",
  "status",
  "version",
  "elevator",
  "address",
  "kind",
  "description",
  "billableDays",
  "idleDays",
  "quantity",
  "unit",
  "unitPrice",
  "net",
  "vatRate",
  "vat",
  "total",
] as const;
const STATUSES = [
  "draft",
  "approved",
  "uploaded",
  "exported",
  "signed",
  "delivered",
  "rejected",
  "superseded",
  "cancelled",
] as const;
const KINDS = ["service_fee", "spare_part", "manual"] as const;

/**
 * GET /api/v1/billing/periods/{month}/statements.xlsx?locale=ro
 * (billing.export): the month's statements line by line, for comparing
 * with the hand-made ones during the parallel run (M2 phase 12). Client
 * names need register.read; without it the column stays empty.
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
      const t = await getTranslations({ locale, namespace: "billing.comparison" });
      const ts = await getTranslations({ locale, namespace: "status.statementVersion" });
      const tk = await getTranslations({ locale, namespace: "billing.lineKinds" });
      const db = getDb();
      const bytes = await exportPeriodComparisonXlsx(
        db,
        ctx,
        {
          month,
          sheet: t("sheet", { month }).slice(0, 31),
          header: COLUMNS.map((c) => t(c)),
          statuses: Object.fromEntries(STATUSES.map((s) => [s, ts(s)])),
          kinds: Object.fromEntries(KINDS.map((k) => [k, tk(k)])),
        },
        async (ids) =>
          new Map(
            ids.length > 0 && can(ctx, "register.read")
              ? (await describeClients(db, ctx, { ids })).map((c) => [c.id, c.name])
              : [],
          ),
      );
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="statements-${month}.xlsx"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "billing.comparisonExport",
  );
}
