import { createHash } from "node:crypto";

import { PgBoss } from "pg-boss";

/**
 * pg-boss wiring (docs/ARCHITECTURE.md section 3.5). The `migrate` container
 * installs the pg-boss schema and creates every queue as the owner role; the
 * worker and app connect as lift_app with `migrate: false`, so they never run
 * DDL. Queues are created explicitly; a job sent to an unknown queue fails.
 */
export const JOBS_SCHEMA = "pgboss";

export interface QueueSpec {
  name: string;
  retryLimit: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  retryDelayMax?: number;
  expireInSeconds?: number;
  deadLetter?: string;
  /** pg-boss queue policy, set when the queue is created (it can't change later). */
  policy?: "standard" | "singleton" | "exclusive";
}

/**
 * Deterministic job id for one subscriber and one event: pg-boss ignores a
 * second insert with the same id, so a relayed event is enqueued at most once
 * per subscriber even if two relays race or a batch is replayed.
 */
export function jobId(subscriber: string, eventId: string): string {
  const hex = createHash("sha256").update(`${subscriber}:${eventId}`).digest("hex");
  // Shape it as a version 8 (custom) RFC 9562 uuid.
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A pg-boss instance for the app or worker: never migrates, never creates the schema. */
export function createJobs(
  connectionString: string,
  options: { supervise?: boolean; schedule?: boolean } = {},
): PgBoss {
  return new PgBoss({
    connectionString,
    schema: JOBS_SCHEMA,
    migrate: false,
    createSchema: false,
    supervise: options.supervise ?? false,
    schedule: options.schedule ?? false,
    // Off by default; stated because it would make maintenance create partitions (DDL).
    persistQueueStats: false,
    max: 4,
  });
}

/**
 * Installs or upgrades the pg-boss schema and creates the queues, then grants
 * lift_app what a worker needs (DML and EXECUTE, no DDL). Run as the owner
 * role, from the migrate script only. Idempotent.
 */
export async function installJobs(
  connectionString: string,
  queues: readonly QueueSpec[],
): Promise<void> {
  const boss = new PgBoss({
    connectionString,
    schema: JOBS_SCHEMA,
    supervise: false,
    schedule: false,
    max: 1,
  });
  let failure: unknown;
  boss.on("error", (error) => {
    failure = error;
  });
  try {
    await boss.start();
    const existing = new Set((await boss.getQueues()).map((queue) => queue.name));
    // pg-boss's scheduler calls create_queue for this internal queue on every start;
    // created here as the owner, the worker's call only finds the row already there.
    if (!existing.has(SEND_IT_QUEUE)) await boss.createQueue(SEND_IT_QUEUE);
    // Dead-letter targets first: createQueue requires them to exist.
    const ordered = [...queues].sort((a, b) => Number(!!a.deadLetter) - Number(!!b.deadLetter));
    for (const { name, policy, ...options } of ordered) {
      if (existing.has(name)) await boss.updateQueue(name, options);
      else await boss.createQueue(name, { ...options, ...(policy ? { policy } : {}) });
    }
    await boss.getDb().executeSql(GRANTS);
  } finally {
    await boss.stop({ graceful: false });
  }
  if (failure) throw failure;
}

const SEND_IT_QUEUE = "__pgboss__send-it";

// Control tables (schema version, queue definitions) are read and updated by
// maintenance but never deleted by the worker; job tables get DML. The worker
// may run create_queue and insert queue rows because pg-boss's scheduler calls
// it at start (for SEND_IT_QUEUE, which exists, so it inserts nothing); it
// still can't create a partitioned queue's table, as lift_app has no CREATE
// on the schema, and can't delete a queue.
// Tables a later pg-boss version adds get their grants when migrate runs again.
const GRANTS = `
  REVOKE ALL ON SCHEMA ${JOBS_SCHEMA} FROM PUBLIC;
  GRANT USAGE ON SCHEMA ${JOBS_SCHEMA} TO lift_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${JOBS_SCHEMA} TO lift_app;
  REVOKE INSERT, DELETE, TRUNCATE ON ${JOBS_SCHEMA}.version FROM lift_app;
  REVOKE DELETE, TRUNCATE ON ${JOBS_SCHEMA}.queue FROM lift_app;
  GRANT INSERT ON ${JOBS_SCHEMA}.queue TO lift_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${JOBS_SCHEMA} TO lift_app;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${JOBS_SCHEMA} TO lift_app;
  REVOKE EXECUTE ON FUNCTION ${JOBS_SCHEMA}.delete_queue(text) FROM lift_app;
`;
