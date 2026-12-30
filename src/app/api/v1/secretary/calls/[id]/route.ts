import { assistantApiRoute } from "@/modules/identity";
import { callIdSchema, getMyCall } from "@/modules/secretary";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/** GET /api/v1/secretary/calls/{id}: the caller's own call; the call window looks while it lasts. */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return assistantApiRoute(
    request,
    async (_req, ctx) => {
      const { id } = await props.params;
      return getMyCall(getDb(), ctx, callIdSchema.parse({ callId: id }));
    },
    "secretary.getMyCall",
  );
}
