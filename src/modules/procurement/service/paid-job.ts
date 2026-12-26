import { runPaidSearchCall } from "@/modules/assistant";
import { actorOnBehalfOf } from "@/modules/identity";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import type { SearchFailure } from "../engine/part-search";
import { Declined, type Pay } from "./find-offers";

/** What the paid jobs of procurement share: searching the web (ADR-108) and reading an answer (ADR-109). */

/** Ends the job with a reason the person sees; no retry. */
export class GiveUp extends Error {
  constructor(readonly failure: SearchFailure) {
    super(failure);
  }
}
/** Another attempt's lease has not run out yet. */
export class StillHeld extends Error {}

const isPermanent = (error: unknown) =>
  error instanceof Declined ||
  (error instanceof Error && "permanent" in error && error.permanent === true);

/** Why the job ends here, or null when another try is worth it. */
export function failureOf(error: unknown, isLastTry: boolean): SearchFailure | null {
  if (error instanceof GiveUp) return error.failure;
  return isPermanent(error) || isLastTry ? "unavailable" : null;
}

/** Pays from the month's purchasing budget, for a person who still has every right to. */
export async function payFor(
  db: Db,
  worker: ActorContext,
  job: { id: string; name: string; userId: string; needs: readonly PermissionCode[] },
  deps: { now?: () => Date },
): Promise<Pay> {
  const person = await actorOnBehalfOf(db, {
    userId: job.userId,
    job: job.name,
    requestId: job.id,
    now: (deps.now ?? (() => new Date()))(),
  });
  if (!person || !job.needs.every((p) => can(person, p))) throw new GiveUp("no_access");
  return async (spend, run) => {
    const paid = await runPaidSearchCall(db, worker, { ...spend, userId: job.userId }, run, deps);
    if (paid.status === "done") return paid.reply;
    throw new GiveUp(paid.status === "budget" ? "budget" : "not_configured");
  };
}
