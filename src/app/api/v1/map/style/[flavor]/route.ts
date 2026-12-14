import { apiRoute } from "@/modules/identity";
import { authorize } from "@/platform/actor";
import type { ActorContext } from "@/platform/actor";
import { serverEnv } from "@/platform/env";
import {
  MAP_FLAVORS,
  MAP_LANGS,
  type MapFlavor,
  protomapsStyle,
} from "@/platform/map/protomaps-style";
import { NotFound } from "@/platform/problem";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/map/style/{light|dark}?lang=ro|ru|en (register.map.read,
 * ADR-071 phase 6): the MapLibre style over the self-hosted tiles. 404 when
 * MAP_TILES_KEY is unset (the pages then use OpenFreeMap and never ask).
 */
export function GET(
  request: Request,
  { params }: { params: Promise<{ flavor: string }> },
): Promise<Response> {
  return apiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      authorize(ctx, "register.map.read");
      const { flavor } = await params;
      const env = serverEnv();
      const known = MAP_FLAVORS.find((f): f is MapFlavor => f === flavor);
      if (!known || !env.MAP_TILES_KEY) throw new NotFound();
      const url = new URL(req.url);
      const asked = url.searchParams.get("lang");
      const lang = MAP_LANGS.find((l) => l === asked) ?? "ro";
      const origin = env.APP_URL ? new URL(env.APP_URL).origin : url.origin;
      return protomapsStyle({ flavor: known, origin, lang, version: env.MAP_TILES_KEY });
    },
    "map.style",
  );
}
