import { getCompanyProfile } from "@/modules/billing";
import {
  runTenderSync,
  sendTenderNotices,
  type SyncResult,
  type TenderFeed,
  TENDERS_SYNC_REQUESTED,
} from "@/modules/tenders";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

export const TENDERS_SYNC = "tenders.sync";

export type TendersJobResult = SyncResult & {
  notices?: { suggestions: number; reminders: number };
};

/**
 * `tenders.sync` (ADR-095): the daily read of the public tenders feed, or
 * "Run Now" (outbox event `tenders.sync_requested.v1`). After a finished
 * run it sends the bells: suggestions new since the last good run (so a
 * failed run's finds are not lost) to whoever decides, and bid
 * deadline reminders to the lead. Our IDNO (from Company Details) lets the
 * run suggest Won or Lost from the published awards.
 */
export function tendersSyncHandler(
  db: Db,
  deps: { feed: TenderFeed },
  now: () => Date = () => new Date(),
) {
  return async (job: { data?: unknown }): Promise<TendersJobResult> => {
    const raw = (job.data ?? {}) as { type?: unknown };
    const manual = raw.type === TENDERS_SYNC_REQUESTED;
    const worker = systemActor(
      "worker:tenders",
      ["tenders.settings", "tenders.decide", "tenders.bid", "billing.read"],
      { requestId: newId() },
    );
    const profile = await getCompanyProfile(db, worker);
    const result = await runTenderSync(db, worker, {
      feed: deps.feed,
      ourIdno: profile?.idno ?? null,
      now,
    });
    if (result.outcome !== "done") return result;
    const notices = await sendTenderNotices(
      db,
      worker,
      { since: result.since, reminders: !manual },
      { now },
    );
    return { ...result, notices };
  };
}
