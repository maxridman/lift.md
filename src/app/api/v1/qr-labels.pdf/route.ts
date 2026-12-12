import { getTranslations } from "next-intl/server";

import { appPdfRenderer } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { renderQrLabels } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/qr-labels.pdf: an A4 sheet of sticker labels (register.qr.manage).
 * A form post (it marks the tags printed, so not a GET): `elevatorId`
 * (repeatable), `buildingId` or `unprinted=true`. Only from the app's own
 * pages (Origin check). Stickers are printed in Romanian, the documents' language.
 */
export async function POST(request: Request): Promise<Response> {
  const env = serverEnv();
  const expected = new URL(env.APP_URL ?? request.url).origin;
  if (request.headers.get("origin") !== expected) {
    return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const params = await req.formData().catch(() => new FormData());
      const elevatorIds = params
        .getAll("elevatorId")
        .filter((v): v is string => typeof v === "string");
      const buildingId = params.get("buildingId");
      const t = await getTranslations({ locale: "ro", namespace: "register.qr" });
      const { pdf } = await renderQrLabels(
        getDb(),
        ctx,
        appPdfRenderer(),
        {
          ...(elevatorIds.length ? { elevatorIds } : {}),
          ...(typeof buildingId === "string" && buildingId ? { buildingId } : {}),
          ...(params.get("unprinted") === "true" ? { unprinted: true } : {}),
        },
        { origin: env.QR_BASE_URL, phone: env.SERVICE_PHONE ?? null, entranceLabel: t("entrance") },
      );
      return new Response(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="lift-qr-stickers.pdf"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "register.qrLabels",
  );
}
