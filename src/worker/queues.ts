import type { QueueSpec } from "@/platform/jobs";

/**
 * Every pg-boss queue (docs/ARCHITECTURE.md section 3.5). The migrate script
 * creates them as the owner; a queue missing here doesn't exist. A job that
 * fails its last retry is copied to `dead_letter` for an admin to inspect.
 */
export const DEAD_LETTER = "dead_letter";

export const QUEUES: readonly QueueSpec[] = [
  { name: DEAD_LETTER, retryLimit: 0 },
  {
    name: "notifications.deliver",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    name: "register.import.validate",
    retryLimit: 2,
    retryDelay: 10,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    name: "register.import.commit",
    retryLimit: 2,
    retryDelay: 10,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Same bytes, same answer: one retry covers a crash or an expiry; the sweep fails what is left.
    name: "bank.ingest-file",
    retryLimit: 1,
    retryDelay: 10,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    name: "bank.commit-import",
    retryLimit: 2,
    retryDelay: 10,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // One transaction per line; a rerun skips decided lines and replaces open suggestions.
    name: "bank.match",
    retryLimit: 2,
    retryDelay: 30,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    // One transaction; a rerun of the same event is skipped (processed_event).
    name: "procurement.notify-created",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // One transaction; a rerun of the same event is skipped (processed_event).
    name: "sales.notify-offer-submitted",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // On the approver's behalf; once per event and one project per sales contract.
    name: "projects.from-offer",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Once per event; the Legal task is closed only while still open.
    name: "projects.contract-registered",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Once per event; a milestone becomes due once (trigger).
    name: "sales.milestones-due",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Set once; a project made by hand carries no contract and is ignored.
    name: "sales.link-project",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // On the sender's behalf; once per event and one live request per part.
    name: "procurement.from-spare-part",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Set once; the same link again is a no-op.
    name: "servicing.link-procurement",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Once per event (processed_event).
    name: "projects.procurement-history",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Reads up to 200 MB from the storage to hash it.
    name: "documents.upload.verify",
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    // One transaction per month; 214 contracts take well under a minute.
    name: "billing.period.generate",
    retryLimit: 2,
    retryDelay: 30,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    name: "billing.inputs.refresh",
    retryLimit: 5,
    retryDelay: 10,
    retryBackoff: true,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Gotenberg can be busy or restarting: retry with backoff.
    name: "billing.statement.render-pdf",
    retryLimit: 6,
    retryDelay: 15,
    retryBackoff: true,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Gotenberg can be busy or restarting: retry with backoff; the PDF is set once.
    name: "sales.offer.render-pdf",
    retryLimit: 6,
    retryDelay: 15,
    retryBackoff: true,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // The submission rows are the real queue (ADR-054); a failed run is picked up by the tick.
    name: "billing.efactura.post",
    retryLimit: 2,
    retryDelay: 60,
    expireInSeconds: 900,
    deadLetter: DEAD_LETTER,
  },
  {
    // Refreshes every reporting view; a run begun after the event covers it (ADR-060).
    name: "reporting.refresh",
    retryLimit: 2,
    retryDelay: 60,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Company directory import (ADR-046, ADR-062): one queued or running at a time,
    // so a manual run while the daily one works is simply dropped.
    name: "companydir.sync",
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 900,
    expireInSeconds: 3600,
    deadLetter: DEAD_LETTER,
  },
  {
    // The code is taken once and Google's codes are single-use: a failure is
    // recorded on the mailbox, not retried (the user connects again).
    name: "mail.connect",
    retryLimit: 0,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // Every minute: enqueues one mail.sync per active mailbox. One round at a time.
    name: "mail.sync-round",
    policy: "exclusive",
    retryLimit: 0,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // One queued or running sync per mailbox (singletonKey = mailbox id); a sync
    // that fails on Google's side simply waits for the next round.
    name: "mail.sync",
    policy: "exclusive",
    retryLimit: 0,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    // Read, archive and trash done here, applied in Gmail; applying twice is harmless.
    name: "mail.modify",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 1800,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // Revoking twice is harmless (an invalid token counts as revoked).
    name: "mail.revoke",
    retryLimit: 5,
    retryDelay: 60,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
];
