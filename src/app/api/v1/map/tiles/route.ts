import { appMapTiles } from "@/composition";
import { tilesApiRoute } from "@/modules/identity";
import { readMapTiles } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/map/tiles (register.map.read, ADR-071 phase 6): one byte range
 * of the self-hosted Moldova map file, as the browser's PMTiles reader asks
 * (`Range: bytes=a-b`, at most 4 MiB). 206 with Content-Range; 404 when no
 * file is configured. Cached for a day in the user's own browser only.
 */
export function GET(request: Request): Promise<Response> {
  return tilesApiRoute(
    request,
    async (req: Request, ctx: ActorContext) => {
      const out = await readMapTiles(
        ctx,
        { range: req.headers.get("range") },
        { mapTiles: appMapTiles() },
      );
      const headers: Record<string, string> = {
        "Content-Type": "application/octet-stream",
        "Content-Range": `bytes ${out.start}-${out.end}/${out.totalBytes}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=86400",
        Vary: "Range",
        "X-Content-Type-Options": "nosniff",
      };
      if (out.etag) headers.ETag = out.etag;
      return new Response(Buffer.from(out.bytes), { status: 206, headers });
    },
    "map.tiles",
  );
}
