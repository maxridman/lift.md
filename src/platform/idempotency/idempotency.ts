import { createHash } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { idempotencyKey } from "../db/schema";
import type { JsonValue } from "../json";
import { type Db, inTransaction, type Tx } from "../db/transaction";
import { Conflict, DomainError } from "../problem/problem";

/**
 * Idempotency keys for POST handlers and server actions (docs/API.md
 * section 2). The key is claimed in its own short transaction, so a
 * concurrent duplicate sees `in_progress` at once (409) instead of waiting on
 * a lock. The work and the stored response commit together; if the work
 * fails the claim is released and the client may retry with the same key.
 * A claim left by a crashed process is taken over after STALE_AFTER; the
 * claim's created_at is its fence, so a slow original can neither complete
 * nor release a claim that was taken over. Responses must be JSON values
 * (money as numbers through platform/money) so a replay is exact.
 */
export interface IdempotentRequest {
  actorId: string;
  key: string;
  /** Method and route template, for example `POST /api/v1/payments`. */
  scope: string;
  body: unknown;
}

export interface IdempotentResult<T> {
  replayed: boolean;
  response: T;
}

const STALE_AFTER = "10 minutes";

class IdempotencyKeyInvalid extends DomainError {
  constructor() {
    super({
      code: "idempotency_key_invalid",
      status: 422,
      errors: [{ path: "idempotencyKey", code: "length" }],
    });
  }
}

class IdempotencyKeyReused extends DomainError {
  constructor() {
    super({ code: "idempotency_key_reused", status: 422 });
  }
}

/** JSON with object keys sorted, so `{a,b}` and `{b,a}` hash the same. Bigints (bani) as `"123n"`. */
function canonical(value: unknown): string {
  if (typeof value === "bigint") return JSON.stringify(`${value}n`);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function requestHash(scope: string, body: unknown): string {
  return createHash("sha256").update(scope).update("\n").update(canonical(body)).digest("hex");
}

type Claim = { replay: JsonValue } | { fence: string };

async function claim(db: Db, request: IdempotentRequest, hash: string): Promise<Claim> {
  const { actorId, key, scope } = request;
  const match = and(eq(idempotencyKey.actorId, actorId), eq(idempotencyKey.key, key));
  // Three tries cover a claim released between our insert and our read.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const [inserted] = await db
      .insert(idempotencyKey)
      .values({ actorId, key, scope, requestHash: hash, status: "in_progress" })
      .onConflictDoNothing()
      .returning({ createdAt: idempotencyKey.createdAt });
    if (inserted) return { fence: inserted.createdAt };

    const [existing] = await db.select().from(idempotencyKey).where(match);
    if (!existing) continue;
    if (existing.requestHash !== hash || existing.scope !== scope) throw new IdempotencyKeyReused();
    if (existing.status === "completed") return { replay: existing.response as JsonValue };
    const [takenOver] = await db
      .update(idempotencyKey)
      .set({ createdAt: sql`clock_timestamp()` })
      .where(
        and(
          match,
          eq(idempotencyKey.status, "in_progress"),
          eq(idempotencyKey.createdAt, existing.createdAt),
          sql`${idempotencyKey.createdAt} < now() - ${STALE_AFTER}::interval`,
        ),
      )
      .returning({ createdAt: idempotencyKey.createdAt });
    if (takenOver) return { fence: takenOver.createdAt };
    throw new Conflict("idempotency_in_progress");
  }
  throw new Conflict("idempotency_in_progress");
}

export async function idempotent<T extends JsonValue>(
  db: Db,
  request: IdempotentRequest,
  work: (tx: Tx) => Promise<T>,
): Promise<IdempotentResult<T>> {
  const { actorId, key, scope } = request;
  if (key.length < 8 || key.length > 128) throw new IdempotencyKeyInvalid();
  const hash = requestHash(scope, request.body);
  const claimed = await claim(db, request, hash);
  if ("replay" in claimed) return { replayed: true, response: claimed.replay as T };

  const ours = and(
    eq(idempotencyKey.actorId, actorId),
    eq(idempotencyKey.key, key),
    eq(idempotencyKey.status, "in_progress"),
    eq(idempotencyKey.createdAt, claimed.fence),
  );
  try {
    const response = await inTransaction(db, async (tx) => {
      const result = await work(tx);
      const [completed] = await tx
        .update(idempotencyKey)
        .set({ status: "completed", response: result })
        .where(ours)
        .returning({ key: idempotencyKey.key });
      // Our claim was taken over while we ran: roll back rather than commit twice.
      if (!completed) throw new Conflict("idempotency_in_progress");
      return result;
    });
    return { replayed: false, response };
  } catch (error) {
    await db
      .delete(idempotencyKey)
      .where(ours)
      .catch(() => undefined); // the original error matters more; the claim expires anyway
    throw error;
  }
}
