import { getMyQuestion } from "@/modules/assistant";
import { assistantApiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { localeSchema } from "../../schemas";

export const dynamic = "force-dynamic";

/** GET /api/v1/assistant/questions/{id}: the person's own question; the panel asks until it is answered. */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return assistantApiRoute(
    request,
    async (req, ctx) => {
      const { id } = await props.params;
      const locale = localeSchema.parse(new URL(req.url).searchParams.get("locale"));
      return getMyQuestion(getDb(), ctx, { id, locale });
    },
    "assistant.getMyQuestion",
  );
}
