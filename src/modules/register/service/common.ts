import { type ActorContext, can } from "@/platform/actor";
import { postgresError, type Tx } from "@/platform/db/transaction";
import { Conflict, Forbidden, type FieldError, PeriodLocked } from "@/platform/problem";

import type { ContractActs, PeriodLock } from "../ports";

export interface Deps {
  now?: () => Date;
  /** Needed by fee changes; they refuse to run without it (fail closed). */
  periodLock?: PeriodLock;
  /** Needed by a change of the statement cycle, which also fails closed. */
  contractActs?: ContractActs;
  /**
   * The next elevator number, only for a change that is always rolled back
   * (billing's preview, ADR-114): the real sequence never gives a number back.
   */
  previewElevatorNo?: () => number;
}
export const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))();

/**
 * Refuses a change to coverage or fees effective from `day` when that month
 * or a later one is closed (ADR-025): those months billed what is there now.
 * Fails closed when composition did not wire the lock.
 */
export async function assertOpenFrom(tx: Tx, deps: Deps, day: string): Promise<void> {
  if (!deps.periodLock) throw new Error("register needs deps.periodLock (wired by composition)");
  if (await deps.periodLock.isLockedFrom(tx, day)) throw new PeriodLocked();
}

/**
 * Takes the shared period key before any contract row. Billing takes the key
 * first and the contract after (ADR-114), so the other order could deadlock.
 */
export async function lockPeriodsFirst(tx: Tx, deps: Deps, day: string): Promise<void> {
  await deps.periodLock?.isLockedFrom(tx, day);
}

/** The person behind a change: a user, or the user a worker acts for. */
export function actingUserId(ctx: ActorContext, permission: string): string {
  if (ctx.kind === "user") return ctx.userId;
  if (ctx.onBehalfOf) return ctx.onBehalfOf;
  throw new Forbidden(permission);
}

/** Fees are visible with billing.read or register.fee.write (docs/DATABASE.md section 3). */
export function canSeeFees(ctx: ActorContext): boolean {
  return can(ctx, "billing.read") || can(ctx, "register.fee.write");
}

const UNIQUE: Record<string, { code: string; path: string }> = {
  client_idno_unique: { code: "idno_taken", path: "idno" },
  client_external_ref_unique: { code: "external_ref_taken", path: "externalRef" },
  building_external_ref_unique: { code: "external_ref_taken", path: "externalRef" },
  elevator_external_ref_unique: { code: "external_ref_taken", path: "externalRef" },
  client_bank_account_iban_unique: { code: "iban_taken", path: "iban" },
  contract_number_unique: { code: "number_taken", path: "number" },
};

/** Maps a unique or exclusion violation to a stable problem; other errors pass through. */
export function registerConflict(error: unknown): Conflict | undefined {
  const pg = postgresError(error);
  if (!pg) return undefined;
  if (pg.code === "23505" && pg.constraint && UNIQUE[pg.constraint]) {
    const { code, path } = UNIQUE[pg.constraint]!;
    return new Conflict(code, [{ path, code } satisfies FieldError]);
  }
  if (pg.code === "23505" && pg.constraint === "elevator_qr_tag_active_uq") {
    // Two rotations or issues for one elevator at once: the second loses.
    return new Conflict("qr_tag_changed");
  }
  if (pg.code === "23505" && pg.constraint === "one_primary_iban") {
    return new Conflict("primary_iban_conflict");
  }
  if (pg.code === "23P01" && pg.constraint === "contract_unit_no_overlap") {
    return new Conflict("coverage_overlap", [{ path: "coverageFrom", code: "coverage_overlap" }]);
  }
  if (pg.code === "23P01" && pg.constraint === "fee_version_no_overlap") {
    return new Conflict("fee_overlap");
  }
  if (pg.code === "23P01" && pg.constraint === "contract_quarterly_no_overlap") {
    return new Conflict("statement_cycle_changed");
  }
  return undefined;
}

export async function mapConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw registerConflict(error) ?? error;
  }
}
