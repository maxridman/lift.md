import { currentBuildId } from "@/platform/build/build-id";

export const dynamic = "force-dynamic";

/**
 * Anonymous: which build the server runs (docs/API.md). Open pages poll it to
 * offer a refresh after a deploy, also inside the Telegram Mini App, which has
 * no reload button. Reveals only Next's random build id.
 */
export function GET(): Response {
  return Response.json({ build: currentBuildId() }, { headers: { "Cache-Control": "no-store" } });
}
