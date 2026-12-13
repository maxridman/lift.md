import { type ActorContext } from "@/platform/actor";
import { postgresError, type Tx } from "@/platform/db/transaction";
import { Conflict, Forbidden, NotFound, PeriodLocked } from "@/platform/problem";

import type { PeriodLock } from "../ports";

export interface Deps {
  now?: () => Date;
  /** Needed by every change that reaches billing; they refuse to run without it (fail closed). */
  periodLock?: PeriodLock;
  /** Where a record came from, when not the web form: a confirmed Telegram report (M5 phase 8). */
  source?: { kind: "telegram"; ref: string };
}
export const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** Refuses a change effective from `day` when that month or a later one is closed (ADR-025). */
export async function assertOpenFrom(tx: Tx, deps: Deps, day: string): Promise<void> {
  if (!deps.periodLock) throw new Error("servicing needs deps.periodLock (wired by composition)");
  if (await deps.periodLock.isLockedFrom(tx, day)) throw new PeriodLocked();
}

/** The person behind a change: a user, or the user a worker acts for. */
export function actingUserId(ctx: ActorContext, permission: string): string {
  if (ctx.kind === "user") return ctx.userId;
  if (ctx.onBehalfOf) return ctx.onBehalfOf;
  throw new Forbidden(permission);
}

/** Maps constraint violations to stable problems; other errors pass through. */
export async function mapConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23P01" && pg.constraint === "idle_period_no_overlap") {
      throw new Conflict("idle_overlap", [{ path: "from", code: "idle_overlap" }]);
    }
    if (pg?.code === "23505" && pg.constraint === "idle_period_open_idx") {
      throw new Conflict("idle_already_open");
    }
    if (pg?.code === "23505" && pg.constraint === "service_log_file_file_idx") {
      throw new Conflict("file_already_attached");
    }
    if (pg?.code === "23503" && pg.constraint?.endsWith("elevator_fk")) throw new NotFound();
    if (pg?.code === "23503" && pg.constraint?.startsWith("service_log_entry_")) {
      throw new NotFound();
    }
    throw error;
  }
}
