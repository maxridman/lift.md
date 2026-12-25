import { getMySpeech } from "@/modules/assistant";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/** GET /api/v1/assistant/questions/{id}/speech: the answer read aloud, for its author only. */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return apiRoute(
    request,
    async (_req, ctx) => {
      const { bytes, mimeType } = await getMySpeech(getDb(), ctx, await props.params);
      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": mimeType,
          "Content-Length": String(bytes.byteLength),
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "assistant.getMySpeech",
  );
}
