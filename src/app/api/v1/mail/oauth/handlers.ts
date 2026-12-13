import { completeConnect, type ConnectDeps } from "@/modules/mail";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { DomainError } from "@/platform/problem";

/** Where the browser lands after Google: the user's mail accounts page. */
export const ACCOUNTS_PATH = "/mail/accounts";

/**
 * GET /api/v1/mail/oauth/callback (ADR-065): Google sends the browser back
 * here with `state` and `code` (or `error`). The service checks the sealed
 * state belongs to this user and stores the code; nothing calls Google here.
 * The browser is redirected to the accounts page with a result code, never
 * with the code or state.
 */
export function oauthCallback(db: Db, deps: ConnectDeps) {
  return async (request: Request, ctx: ActorContext): Promise<Response> => {
    const params = new URL(request.url).searchParams;
    // A plain Response: Response.redirect's headers are immutable, and the
    // route runner adds Cache-Control.
    const back = (result: string) =>
      new Response(null, {
        status: 303,
        headers: {
          Location: `${new URL(deps.appUrl).origin}${ACCOUNTS_PATH}?result=${encodeURIComponent(result)}`,
        },
      });
    try {
      const done = await completeConnect(db, ctx, deps, {
        state: params.get("state") ?? "",
        code: params.get("code") ?? undefined,
        error: params.get("error") ?? undefined,
      });
      return back(done.status === "connecting" ? "connecting" : "consent_denied");
    } catch (error) {
      if (error instanceof DomainError && error.status < 500) return back(error.code);
      if (error instanceof Error && error.name === "ZodError") return back("validation");
      throw error;
    }
  };
}
