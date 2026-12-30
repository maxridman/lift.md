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
    // A printed sticker job (ADR-072): one transaction, a rerun is skipped (processed_event).
    name: "register.qr.mark-printed",
    retryLimit: 3,
    retryDelay: 10,
    expireInSeconds: 60,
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
    // A web search for a part (ADR-108), two model calls. The service itself makes at most two
    // attempts; the later retries only outlast the lease of a worker stopped halfway (4 min).
    name: "procurement.part-search",
    retryLimit: 6,
    retryDelay: 10,
    retryBackoff: true,
    expireInSeconds: 230,
    deadLetter: DEAD_LETTER,
  },
  {
    // Reading a supplier's pasted answer (ADR-109), one model call; retries as for the part search (lease 2 min).
    name: "procurement.read-answer",
    retryLimit: 5,
    retryDelay: 10,
    retryBackoff: true,
    expireInSeconds: 110,
    deadLetter: DEAD_LETTER,
  },
  {
    // News (ADR-100 part B): a proposal tells the publishers.
    name: "news.notify-publishers",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // The CRM assistant's answer (ADR-105): its author waits, so retries are quick and few.
    name: "assistant.answer",
    retryLimit: 2,
    retryDelay: 2,
    expireInSeconds: 150,
    deadLetter: DEAD_LETTER,
  },
  {
    // An answer read aloud (ADR-105 step 4): one try, the person can press again.
    name: "assistant.speak",
    retryLimit: 0,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // The line for a call to the secretary (ADR-123): one try, the caller is waiting and can call again.
    name: "secretary.connect",
    retryLimit: 0,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Why a call to the secretary never reached us (ADR-123), for the log; at most three short reads.
    name: "secretary.check-line",
    retryLimit: 1,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Improvement requests (ADR-100 part C): a new request or the author's reply tells the Global Admin.
    name: "suggestions.notify-managers",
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
    // A CRM bell notice to the person's devices (ADR-119): decides once per event.
    name: "notifications.push",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // One push to one device (ADR-119); a busy push service is tried again for about an hour.
    name: "notifications.push-send",
    retryLimit: 6,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // A CRM bell notice to the person's Telegram (ADR-097); once per event.
    name: "telegram.bell-notice",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // A task or its reminder to the person's Telegram (ADR-089); once per event.
    name: "telegram.task-notice",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // A recorded visit into its author's roster (ADR-081); running it twice changes nothing.
    name: "roster.visit-recorded",
    retryLimit: 3,
    retryDelay: 30,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // A visit's voice notes to speech-to-text (2026-12-14), retried like the bot's.
    name: "servicing.transcribe",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 1800,
    expireInSeconds: 600,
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
    // Bytes of a purged file (ADR-111): retried for about two days while the storage is down.
    name: "documents.erase-file",
    retryLimit: 12,
    retryDelay: 60,
    retryBackoff: true,
    retryDelayMax: 21_600,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // The nightly purge of Files' bin (ADR-111); a failed night is caught up by the next.
    name: "files.purge-bin",
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 300,
    expireInSeconds: 1800,
    deadLetter: DEAD_LETTER,
  },
  {
    // One Telegram update (ADR-063): small and quick; a crash or expiry is retried.
    name: "telegram.process-update",
    retryLimit: 3,
    retryDelay: 5,
    retryBackoff: true,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // One report file from Telegram (up to 200 MB through our bot-api server): retried on
    // network errors; two at a time keeps the worker's memory bounded.
    name: "telegram.fetch-media",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 900,
    expireInSeconds: 900,
    deadLetter: DEAD_LETTER,
  },
  {
    // One voice note to speech-to-text (M5 phase 6): a minute of audio takes seconds; 429 and
    // 5xx are retried with backoff.
    name: "telegram.transcribe",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 1800,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    // One report to suggestions through the LLM (M5 phase 6); retried like the transcription.
    name: "telegram.structure",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 1800,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // A closed visit's extra status through the LLM (bot v2, ADR-091); retried like sorting.
    name: "telegram.visit-status",
    retryLimit: 5,
    retryDelay: 30,
    retryBackoff: true,
    retryDelayMax: 1800,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // A report's words read before its lift is known: the sender waits for the bot's question,
    // so a failed model call falls back to the raw words inside the job (few, quick retries).
    name: "telegram.understand",
    retryLimit: 2,
    retryDelay: 5,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // One bot message; network errors and 429 are retried with backoff.
    name: "telegram.send",
    retryLimit: 5,
    retryDelay: 5,
    retryBackoff: true,
    retryDelayMax: 600,
    expireInSeconds: 60,
    deadLetter: DEAD_LETTER,
  },
  {
    // Reminders before meetings and timed tasks (ADR-099): every minute, one run at a
    // time; a reminder sent is recorded, so a retry sends nothing twice.
    name: "tasks.calendar-reminders",
    policy: "exclusive",
    retryLimit: 1,
    retryDelay: 20,
    expireInSeconds: 120,
    deadLetter: DEAD_LETTER,
  },
  {
    // Task reminders (CRM revision 2 PR F, ADR-083): every 15 minutes, one run at a time.
    name: "tasks.reminders",
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 60,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Morning reminders for stops left open (M5 phase 9, F8); one run at a time, and
    // a repeat the same day sends nothing (one reminder a day per stop).
    name: "telegram.idle-reminder",
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 300,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
  {
    // Morning reminder of UPS full discharges due (ADR-118); one transaction, one run at a
    // time, and a repeat the same day sends nothing.
    name: "servicing.ups-reminder",
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 300,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // ClamAV scan of one stored file (ADR-063); a 200 MB video takes about a minute.
    name: "documents.scan-file",
    retryLimit: 5,
    retryDelay: 60,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 900,
    deadLetter: DEAD_LETTER,
  },
  {
    // Batches of 50 older files; each batch queues the next one. Singleton: one batch at a
    // time, so a worker restart can't start a second chain scanning the same files.
    name: "documents.rescan",
    policy: "singleton",
    retryLimit: 3,
    retryDelay: 300,
    expireInSeconds: 3600,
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
    // "Find missing pins" (ADR-071): up to 500 addresses at one a second, about 9 minutes.
    // Each pin is its own transaction, so a retry skips what was found.
    name: "register.location.lookup",
    policy: "exclusive",
    retryLimit: 1,
    retryDelay: 600,
    expireInSeconds: 900,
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
    // The National Bank's daily rates (ADR-107): one queued or running at a time.
    // The first run reads a whole year, one short request a day of rates.
    name: "currency.official-rates",
    policy: "exclusive",
    retryLimit: 3,
    retryDelay: 1800,
    expireInSeconds: 1800,
    deadLetter: DEAD_LETTER,
  },
  {
    // Our bank's rates (ADR-110): the next hour's run is the retry, so one failure is
    // not repeated against the service's monthly number of requests.
    name: "currency.bank-rates",
    policy: "exclusive",
    retryLimit: 0,
    expireInSeconds: 1200,
    deadLetter: DEAD_LETTER,
  },
  {
    // The daily read of MTender (ADR-095): one queued or running at a time; the
    // run itself keeps its cursor, so a retry continues where the last one stopped.
    name: "tenders.sync",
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
    // Someone is waiting to open the file: soon again, then give up (opening it asks anew).
    name: "mail.fetch-attachments",
    retryLimit: 3,
    retryDelay: 10,
    retryBackoff: true,
    retryDelayMax: 120,
    expireInSeconds: 300,
    deadLetter: DEAD_LETTER,
  },
  {
    // Every attempt after the first looks for the message in Gmail before sending it. The delay
    // is longer than the gap an attempt keeps from the one before (service/send.ts).
    name: "mail.send",
    retryLimit: 5,
    retryDelay: 75,
    retryBackoff: true,
    retryDelayMax: 900,
    expireInSeconds: 600,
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
