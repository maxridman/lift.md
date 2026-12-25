import { getDb } from "@/platform/db";
import { Forbidden, ValidationFailed } from "@/platform/problem";
import { searchParamsObject } from "@/platform/http/api";
import { askByVoice, MAX_AUDIO_BYTES } from "@/modules/assistant";
import { apiRoute } from "@/modules/identity";

import { sameOrigin } from "../../same-origin";
import { readLimited } from "../read-limited";
import { voiceQuerySchema } from "../schemas";

export const dynamic = "force-dynamic";

/** POST /api/v1/assistant/voice: a recorded question, the bytes as the body (assistant.use, ADR-105). */
export function POST(request: Request): Promise<Response> {
  return apiRoute(
    request,
    async (req, ctx) => {
      if (!sameOrigin(req)) throw new Forbidden("assistant.use");
      const input = voiceQuerySchema.parse(searchParamsObject(req));
      const bytes = await readLimited(req, MAX_AUDIO_BYTES);
      if (!bytes) throw new ValidationFailed([{ path: "audio", code: "assistant_recording" }]);
      return askByVoice(getDb(), ctx, input, bytes);
    },
    "assistant.askByVoice",
  );
}
