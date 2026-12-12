import { type ActorContext, can } from "@/platform/actor";
import { postgresError } from "@/platform/db/transaction";
import { Conflict, Forbidden, type FieldError } from "@/platform/problem";

import type { PeriodLock } from "../ports";

export interface Deps {
  now?: () => Date;
  /** Needed by fee changes; they refuse to run without it (fail closed). */
  periodLock?: PeriodLock;
}
export const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))();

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
  return undefined;
}

export async function mapConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw registerConflict(error) ?? error;
  }
}
