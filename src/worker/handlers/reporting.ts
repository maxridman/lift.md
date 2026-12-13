import type { Job } from "pg-boss";
import { z } from "zod";

import { PERIOD_CLOSED, PERIOD_REOPENED } from "@/modules/billing";
import { notifyPermissionHolders } from "@/modules/notifications";
import {
  REFRESH_REQUESTED,
  refreshErrorCode,
  type RefreshTrigger,
  refreshReports,
} from "@/modules/reporting";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

/** The events that refresh the reporting views, and the trigger each records. */
export const REFRESH_TRIGGER_OF: Readonly<Record<string, RefreshTrigger>> = {
  [PERIOD_CLOSED]: "period_closed",
  [PERIOD_REOPENED]: "period_reopened",
  [REFRESH_REQUESTED]: "manual",
};

/** The nightly schedule's job data (no event behind it). */
export const NIGHTLY = { trigger: "nightly" } as const;

const jobSchema = z.union([
  z.object({ eventId: z.uuid(), type: z.string(), occurredAt: z.iso.datetime() }),
  z.object({ trigger: z.literal("nightly") }),
]);
type JobLike = Pick<Job<unknown>, "data" | "retryCount">;

/**
 * `reporting.refresh` (M7 phase 5, ADR-060): refreshes the reporting views
 * after a month is closed or reopened, on "Refresh now" and nightly. A
 * refresh begun after the event covers it, so a burst of events runs once.
 * A failure is logged as a failed run and rethrown for pg-boss to retry; the
 * last retry also tells the admins. The previous data stays readable.
 */
export function refreshReportsHandler(db: Db, retryLimit: number) {
  return async (job: JobLike) => {
    const parsed = jobSchema.safeParse(job.data);
    if (!parsed.success) return { outcome: "invalid_job" as const };
    const data = parsed.data;
    let trigger: RefreshTrigger;
    let requestedAt: Date | undefined;
    if ("eventId" in data) {
      const mapped = REFRESH_TRIGGER_OF[data.type];
      if (!mapped) return { outcome: "unknown_event" as const };
      trigger = mapped;
      requestedAt = new Date(data.occurredAt);
    } else {
      trigger = data.trigger;
    }
    const ctx = systemActor("worker:reporting.refresh", ["reporting.refresh", "admin.jobs.read"], {
      requestId: "eventId" in data ? data.eventId : newId(),
    });
    try {
      const { status } = await refreshReports(db, ctx, { trigger, requestedAt });
      return { outcome: status, trigger };
    } catch (error) {
      if (job.retryCount >= retryLimit) {
        await notifyPermissionHolders(db, ctx, {
          template: "reporting.refresh.failed",
          data: { errorCode: refreshErrorCode(error) },
        });
      }
      throw error;
    }
  };
}
