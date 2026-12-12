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

/** The SQLSTATE and constraint of a Postgres error, also when wrapped by Drizzle. */
export function postgresError(error: unknown): { code: string; constraint?: string } | undefined {
  let cause: unknown = error;
  for (let depth = 0; depth < 5 && cause && typeof cause === "object"; depth += 1) {
    const { code, constraint } = cause as { code?: unknown; constraint?: unknown };
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      return { code, constraint: typeof constraint === "string" ? constraint : undefined };
    }
    cause = (cause as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Escapes LIKE wildcards in user input (use with the default backslash escape). */
export function likeEscape(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
