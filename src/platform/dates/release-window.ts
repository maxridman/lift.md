import { todayInChisinau } from "./dates";

/** Put in a release PR's title (and so in its merge commit) to deploy during billing close anyway. */
export const RELEASE_OVERRIDE_TOKEN = "[billing-close-override]";

/**
 * Production deploys avoid days 1 to 3 of each month, Chisinau time, while
 * accounting closes billing (CLAUDE.md workflow 5, Phase 5 plan scope 7).
 * Returns null when a release may go out, else the reason.
 */
export function releaseWindowProblem(now: Date, releaseText: string): "billing_close" | null {
  if (releaseText.includes(RELEASE_OVERRIDE_TOKEN)) return null;
  const day = Number(todayInChisinau(now).slice(8, 10));
  return day <= 3 ? "billing_close" : null;
}
