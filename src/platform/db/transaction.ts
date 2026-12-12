import type { NodePgDatabase } from "drizzle-orm/node-postgres";

/** The process-wide Drizzle handle (see getDb). */
export type Db = NodePgDatabase;

/** The handle Drizzle passes to a transaction callback. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** What a module's db/ functions accept: the pool handle or an open transaction. */
export type DbExecutor = Db | Tx;

/**
 * Runs `work` in a transaction. Called with an open transaction it opens a
 * savepoint instead, so services compose: a nested call commits only with
 * its parent, and a nested failure rolls back only the nested work.
 * A business mutation and its audit row go through one of these (CLAUDE.md).
 */
export function inTransaction<T>(executor: DbExecutor, work: (tx: Tx) => Promise<T>): Promise<T> {
  return executor.transaction(work);
}
