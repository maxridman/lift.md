import { apiRoute } from "@/modules/identity";
import { renderQrLabelsZpl } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { forbidden, labelFilter, labelSettings } from "../qr-labels-form";
import { sameOrigin } from "../same-origin";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/qr-labels.zpl: the same stickers as 70 x 32 mm labels in ZPL
 * for a Zebra printer (register.qr.manage, ADR-072). Same form fields and
 * Origin check as qr-labels.pdf; it also marks the tags printed.
 */
export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return forbidden();
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const { zpl } = await renderQrLabelsZpl(
        getDb(),
        ctx,
        await labelFilter(req),
        await labelSettings(),
      );
      return new Response(zpl, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="lift-qr-stickers.zpl"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "register.qrLabels",
  );
}
