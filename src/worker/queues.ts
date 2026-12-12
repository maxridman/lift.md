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
    // Reads up to 200 MB from the storage to hash it.
    name: "documents.upload.verify",
    retryLimit: 3,
    retryDelay: 30,
    retryBackoff: true,
    expireInSeconds: 600,
    deadLetter: DEAD_LETTER,
  },
];
