import { appPdfRenderer } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { renderQrLabels } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { forbidden, labelFilter, labelSettings } from "../qr-labels-form";
import { sameOrigin } from "../same-origin";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/qr-labels.pdf: an A4 sheet of sticker labels (register.qr.manage).
 * A form post (it marks the tags printed, so not a GET): `elevatorId`
 * (repeatable), `buildingId` or `unprinted=true`. Only from the app's own
 * pages (Origin check). Stickers are printed in Romanian, the documents' language.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return forbidden();
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const { pdf } = await renderQrLabels(
        getDb(),
        ctx,
        appPdfRenderer(),
        await labelFilter(req),
        await labelSettings(),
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
