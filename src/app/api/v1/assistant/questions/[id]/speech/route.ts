import { getMySpeech } from "@/modules/assistant";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { byteRange } from "../../../byte-range";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/assistant/questions/{id}/speech: the answer read aloud, for its author only.
 * One byte range is answered with 206: Safari plays nothing without it.
 */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return apiRoute(
    request,
    async (req, ctx) => {
      const { bytes, mimeType } = await getMySpeech(getDb(), ctx, await props.params);
      const total = bytes.byteLength;
      const range = byteRange(req.headers.get("range"), total);
      const headers = {
        "Content-Type": mimeType,
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
      };
      if (range === "unsatisfiable") {
        return new Response(null, {
          status: 416,
          headers: { ...headers, "Content-Range": `bytes */${total}` },
        });
      }
      const { start, end } = range ?? { start: 0, end: total - 1 };
      return new Response(new Uint8Array(bytes.slice(start, end + 1)), {
        status: range ? 206 : 200,
        headers: {
          ...headers,
          "Content-Length": String(end - start + 1),
          ...(range ? { "Content-Range": `bytes ${start}-${end}/${total}` } : {}),
        },
      });
    },
    "assistant.getMySpeech",
  );
}
