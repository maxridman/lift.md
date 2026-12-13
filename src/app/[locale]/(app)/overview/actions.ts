"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import { requestRefresh } from "@/modules/reporting";
import { getDb } from "@/platform/db";
import { RateLimited } from "@/platform/problem";

/* "Refresh now" on the overview (M7 phase 7); the service authorizes again. */
export async function requestRefreshAction(raw: unknown) {
  return runAction(
    raw,
    z.object({}),
    async (ctx) => {
      const result = await requestRefresh(getDb(), ctx);
      // Refreshed within the last minute: say so as the standard rate-limit problem.
      if (result.status === "recent") throw new RateLimited(result.retryAfterSeconds);
      return result;
    },
    { name: "reporting.requestRefresh" },
  );
}
