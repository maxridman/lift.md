import { getTranslations } from "next-intl/server";

import { exportReceivablesXlsx } from "@/modules/billing";
import { apiRoute } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

const LOCALES = ["ro", "ru", "en"] as const;
const COLUMNS = [
  "client",
  "status",
  "outstanding",
  "overdue",
  "oldestOverdue",
  "statements",
  "credit",
] as const;

/**
 * GET /api/v1/billing/receivables.xlsx?locale=ro (billing.export): the
 * receivables per client on today's business date, column titles in the
 * requested UI language.
 */
export function GET(request: Request): Promise<Response> {
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const asked = new URL(req.url).searchParams.get("locale");
      const locale = LOCALES.find((l) => l === asked) ?? "ro";
      const t = await getTranslations({ locale, namespace: "billing.receivables" });
      const bytes = await exportReceivablesXlsx(getDb(), ctx, {
        sheet: t("title").slice(0, 31),
        header: COLUMNS.map((c) => t(c)),
        statuses: {
          overdue: t("statuses.overdue"),
          open: t("statuses.open"),
          credit: t("statuses.credit"),
        },
      });
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="receivables.xlsx"',
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "billing.receivablesExport",
  );
}
