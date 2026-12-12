import { sql } from "drizzle-orm";
import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import { openCredential, readCredentialMeta, writeCredential } from "@/platform/credentials";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict } from "@/platform/problem";

import {
  type ClaimedSubmission,
  claimDueSubmissions,
  moveInvoiceVersions,
  postponeChecks,
  selectDueChecks,
  selectXmlSources,
  setInvoiceReference,
  setInvoiceStatus,
  settleSubmission,
} from "../db/efactura";
import { lockPeriodsShared } from "../db/statements";
import {
  EFACTURA_STATUS,
  type EFacturaCredentials,
  type EFacturaGateway,
  type EFacturaGatewayFactory,
  type FoundInvoice,
  type PostResult,
} from "../efactura/gateway";
import { mappingProblems, toEFacturaInvoice } from "../efactura/map";
import { buildInvoicesXml, EFACTURA_BATCH, type EFacturaInvoice } from "../efactura/xml";
import { efacturaSettingsSchema } from "../schemas";
import { actingUser } from "./generate";
import { EFACTURA_PROVIDER } from "./invoices";

/**
 * The e-Factura worker side (ADR-054) and the API user settings.
 *
 * Exactly one draft per invoice: a row is claimed (`in_flight`, attempts
 * + 1, fenced on the claim time) and stamped `last_post_at` before the call.
 * Any later attempt searches e-Factura for our invoice id first, and within
 * `POST_GRACE_MS` of a post it only searches. A call without an answer
 * leaves the row `unknown` with a growing delay; after `MAX_ATTEMPTS` it
 * fails and the uploaders are notified. A refused batch is retried one
 * invoice at a time so one bad invoice fails alone.
 */
const UPLOAD = "billing.efactura.upload" as const;
const MANAGE = "admin.integrations.manage" as const;

export const MAX_ATTEMPTS = 8;
/** After a post, only searches for this long: e-Factura may accept a batch asynchronously. */
export const POST_GRACE_MS = 30 * 60_000;
/** A run stops claiming after this; a claim older than STALE_CLAIM_MS is taken over. */
const RUN_BUDGET_MS = 5 * 60_000;
const STALE_CLAIM_MS = 30 * 60_000;
const FIRST_CHECK_MS = 10 * 60_000;
const CHECK_EVERY_MS = 60 * 60_000;
const NO_ANSWER_CHECK_MS = 15 * 60_000;
const CHECKS_PER_RUN = 100;
const MAX_BATCHES_PER_RUN = 10;

const SIGNED = new Set<number>([
  EFACTURA_STATUS.signedBySupplier,
  EFACTURA_STATUS.acceptedByBuyer,
  EFACTURA_STATUS.archived,
  EFACTURA_STATUS.sentToBuyer,
  EFACTURA_STATUS.signedByBuyer,
  EFACTURA_STATUS.transported,
]);
const REJECTED: Record<number, string> = {
  [EFACTURA_STATUS.refusedByBuyer]: "refused by the buyer in e-Factura",
  [EFACTURA_STATUS.cancelledBySupplier]: "cancelled in e-Factura",
};

/** Minutes until the next try after an attempt without an answer: 2, 4, 8 … up to 60. */
export function retryDelayMs(attempts: number): number {
  return Math.min(2 ** Math.max(1, attempts), 60) * 60_000;
}

/** Error text kept on a row and in the audit: short, single line, no XML. */
function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : "unknown error";
  return message.replace(/\s+/g, " ").slice(0, 300) || "unknown error";
}

export interface EFacturaSettings {
  mode: "soap" | "fake";
  configured: boolean;
  username: string | null;
  endpoint: string | null;
  updatedAt: Date | null;
}

/** The API user settings without the password. */
export async function getEFacturaSettings(
  db: DbExecutor,
  ctx: ActorContext,
  deps: { mode: "soap" | "fake" },
): Promise<EFacturaSettings> {
  authorize(ctx, MANAGE);
  const row = await readCredentialMeta(db, EFACTURA_PROVIDER);
  return {
    mode: deps.mode,
    configured: row !== null,
    username: typeof row?.meta.username === "string" ? row.meta.username : null,
    endpoint: typeof row?.meta.endpoint === "string" ? row.meta.endpoint : null,
    updatedAt: row?.rotatedAt ?? null,
  };
}

/** Saves the API user; the password is sealed and never written to the audit log. */
export async function saveEFacturaSettings(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof efacturaSettingsSchema>,
  deps: { box: SecretBox; now?: () => Date },
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = efacturaSettingsSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const before = await readCredentialMeta(tx, EFACTURA_PROVIDER);
    if (!before && !data.password) throw new Conflict("efactura_password_required");
    await writeCredential(tx, deps.box, {
      provider: EFACTURA_PROVIDER,
      secret: data.password ?? null,
      meta: { username: data.username, endpoint: data.endpoint },
      by,
      at: now,
    });
    await recordAudit(tx, ctx, {
      action: "admin.integrations.save",
      entityType: "integration_credential",
      entityId: EFACTURA_PROVIDER,
      before: before
        ? {
            username: String(before.meta.username ?? ""),
            endpoint: String(before.meta.endpoint ?? ""),
          }
        : null,
      after: { username: data.username, endpoint: data.endpoint, passwordChanged: !!data.password },
    });
  });
}

async function credentials(db: DbExecutor, box: SecretBox): Promise<EFacturaCredentials | null> {
  const stored = await openCredential(db, box, EFACTURA_PROVIDER);
  if (!stored) return null;
  const { username, endpoint } = stored.meta;
  if (typeof username !== "string" || typeof endpoint !== "string") return null;
  return { username, endpoint, password: stored.secret };
}

async function gatewayFor(
  db: DbExecutor,
  deps: { factory: EFacturaGatewayFactory; box: SecretBox | null },
): Promise<EFacturaGateway | null> {
  if (deps.factory.mode === "fake") return deps.factory.create(null);
  if (!deps.box) return null;
  const creds = await credentials(db, deps.box);
  return creds ? deps.factory.create(creds) : null;
}

export interface UploadRun {
  outcome: "done" | "not_configured";
  posted: number;
  created: number;
  unknown: number;
  failed: number;
}

type Deps = { factory: EFacturaGatewayFactory; box: SecretBox | null; now?: () => Date };
type Prepared = { c: ClaimedSubmission; invoice: EFacturaInvoice };

/**
 * Posts every due upload of this gateway (worker only: `billing.efactura.post`
 * and the periodic tick). Claims skip locked rows and every write is fenced
 * on the claim, so overlapping runs never post one invoice twice. A run stops
 * claiming after `RUN_BUDGET_MS`, well inside the stale-claim takeover.
 */
export async function processEFacturaUploads(
  db: Db,
  ctx: ActorContext,
  deps: Deps,
): Promise<UploadRun> {
  authorize(ctx, UPLOAD);
  const now = deps.now ?? (() => new Date());
  const run: UploadRun = { outcome: "done", posted: 0, created: 0, unknown: 0, failed: 0 };
  const gateway = await gatewayFor(db, deps);
  if (!gateway) return { ...run, outcome: "not_configured" };

  const problems = new Map<string, number>();
  const bump = (month: string) => problems.set(month, (problems.get(month) ?? 0) + 1);

  const fail = async (c: ClaimedSubmission, message: string, unconfirmed?: boolean) => {
    if (await recordFailed(db, ctx, c, message, now(), unconfirmed)) {
      run.failed += 1;
      bump(c.month);
    }
  };
  const noAnswer = async (items: readonly ClaimedSubmission[], error: unknown) => {
    for (const c of items) {
      if (c.attempts >= MAX_ATTEMPTS) {
        await fail(c, `no answer after ${c.attempts} attempts: ${errorText(error)}`);
      } else if (await recordNoAnswer(db, c, errorText(error), now())) {
        run.unknown += 1;
      }
    }
  };
  const created = async (c: ClaimedSubmission, found: FoundInvoice) => {
    if (await recordCreated(db, ctx, c, found, now())) run.created += 1;
  };

  const post = async (items: readonly Prepared[]): Promise<void> => {
    if (items.length === 0) return;
    let xml: string;
    try {
      xml = buildInvoicesXml(items.map((p) => p.invoice));
    } catch (error) {
      for (const p of items) await fail(p.c, `not writable: ${errorText(error)}`, false);
      return;
    }
    // Recorded before the call: from now on a retry searches, and waits out the grace period.
    const sent: Prepared[] = [];
    for (const p of items) if (await markPosted(db, p.c, now())) sent.push(p);
    if (sent.length === 0) return;
    if (sent.length !== items.length) xml = buildInvoicesXml(sent.map((p) => p.invoice));
    let result: PostResult;
    try {
      result = await gateway.post(xml, newId(now()));
    } catch (error) {
      run.posted += sent.length;
      await noAnswer(
        sent.map((p) => p.c),
        error,
      );
      return;
    }
    run.posted += sent.length;
    if (!result.accepted) {
      // A refusal created nothing: find the bad invoice by sending each alone.
      if (sent.length > 1) {
        for (const p of sent) await post([p]);
      } else {
        await fail(sent[0]!.c, `refused by e-Factura: ${result.message}`, false);
      }
      return;
    }
    let found: FoundInvoice[];
    try {
      found = await gateway.findByExternalIds(sent.map((p) => p.c.invoiceId));
    } catch (error) {
      await noAnswer(
        sent.map((p) => p.c),
        error,
      );
      return;
    }
    const byId = new Map(found.map((f) => [f.externalId, f]));
    for (const { c } of sent) {
      const f = byId.get(c.invoiceId);
      if (f) await created(c, f);
      else await noAnswer([c], new Error("posted, not visible in e-Factura yet"));
    }
  };

  const handle = async (claimed: ClaimedSubmission[]) => {
    // Anything that may already have a draft is looked up before it is posted.
    const maybe = claimed.filter((c) => c.lastPostAt !== null || c.attempts > 1);
    let already = new Map<string, FoundInvoice>();
    if (maybe.length > 0) {
      try {
        const found = await gateway.findByExternalIds(maybe.map((c) => c.invoiceId));
        already = new Map(found.map((f) => [f.externalId, f]));
      } catch (error) {
        await noAnswer(claimed, error);
        return;
      }
    }
    const toPost: ClaimedSubmission[] = [];
    for (const c of claimed) {
      const f = already.get(c.invoiceId);
      const at = now();
      if (f) {
        await created(c, f);
      } else if (c.lastPostAt && at.getTime() - c.lastPostAt.getTime() < POST_GRACE_MS) {
        // A post went out recently and isn't visible yet: wait, never post twice in the grace period.
        if (c.attempts >= MAX_ATTEMPTS) {
          await fail(c, `not visible in e-Factura after ${c.attempts} attempts`);
        } else {
          const next = new Date(c.lastPostAt.getTime() + POST_GRACE_MS);
          if (await recordNoAnswer(db, c, "posted, not visible in e-Factura yet", at, next)) {
            run.unknown += 1;
          }
        }
      } else if (c.attempts > MAX_ATTEMPTS) {
        await fail(c, `gave up after ${c.attempts - 1} attempts`);
      } else {
        toPost.push(c);
      }
    }
    if (toPost.length === 0) return;
    const sources = await selectXmlSources(
      db,
      toPost.map((c) => c.invoiceId),
    );
    const byId = new Map(sources.map((s) => [s.id, toEFacturaInvoice(s)]));
    const ready: Prepared[] = [];
    for (const c of toPost) {
      const invoice = byId.get(c.invoiceId);
      const issues = invoice ? mappingProblems(invoice) : ["missing"];
      if (invoice && issues.length === 0) ready.push({ c, invoice });
      else await fail(c, `not writable: ${issues.join(", ")}`, false);
    }
    await post(ready);
  };

  const started = Date.now();
  try {
    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      if (Date.now() - started > RUN_BUDGET_MS) break;
      const claimed = await claimDueSubmissions(db, {
        now: now(),
        limit: EFACTURA_BATCH,
        staleMs: STALE_CLAIM_MS,
        gateway: gateway.mode,
      });
      if (claimed.length === 0) break;
      await handle(claimed);
    }
  } finally {
    if (problems.size > 0) await notifyProblems(db, ctx, problems);
  }
  return run;
}

async function notifyProblems(db: Db, ctx: ActorContext, problems: Map<string, number>) {
  await db.transaction(async (tx) => {
    for (const [month, count] of problems) {
      await notifyPermissionHolders(tx, ctx, {
        template: "billing.efactura.problem",
        data: { month, count },
      });
    }
  });
}

/** Stamps the claim as posted (fenced); false when another worker took the row. */
async function markPosted(db: Db, c: ClaimedSubmission, at: Date): Promise<boolean> {
  return db.transaction((tx) =>
    settleSubmission(
      tx,
      c.id,
      { state: "in_flight", at, lastPostAt: at, postedUnconfirmed: true },
      { state: "in_flight", claimedAt: c.claimedAt },
    ),
  );
}

async function invoiceStatus(tx: Tx, invoiceId: string): Promise<string | null> {
  const { rows } = await tx.execute<{ status: string }>(
    sql`SELECT status FROM billing.invoice WHERE id = ${invoiceId}`,
  );
  return rows[0]?.status ?? null;
}

/**
 * The draft exists in e-Factura. Under the shared period key nobody else can
 * replace or export the invoice, so its status read here holds: when it is
 * still approved it and its statements become uploaded; otherwise (replaced
 * meanwhile) only the submission is recorded and the audit says to cancel
 * the draft in e-Factura.
 */
async function recordCreated(
  db: Db,
  ctx: ActorContext,
  c: ClaimedSubmission,
  found: FoundInvoice,
  at: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockPeriodsShared(tx);
    const ok = await settleSubmission(
      tx,
      c.id,
      {
        state: "draft_created",
        at,
        seria: found.seria,
        number: found.number,
        efacturaStatus: found.status,
        nextAttemptAt: new Date(at.getTime() + FIRST_CHECK_MS),
        lastError: null,
        postedUnconfirmed: false,
      },
      { state: "in_flight", claimedAt: c.claimedAt },
    );
    if (!ok) return false;
    const status = await invoiceStatus(tx, c.invoiceId);
    const live = status === "approved";
    if (live) {
      await moveInvoiceVersions(tx, c.invoiceId, "approved", "uploaded", c.requestedBy, at);
      await setInvoiceStatus(tx, c.invoiceId, ["approved"], "uploaded", c.requestedBy, at);
      await setInvoiceReference(tx, c.invoiceId, `${found.seria} ${found.number}`);
    }
    await recordAudit(tx, ctx, {
      action: "billing.efactura.upload",
      entityType: "invoice",
      entityId: c.invoiceId,
      before: { status },
      after: {
        status: live ? "uploaded" : status,
        seria: found.seria,
        number: found.number,
        attempts: c.attempts,
        ...(live ? {} : { cancelInEFactura: true }),
      },
    });
    return true;
  });
}

/** Records an attempt without an answer and when to look again; false when the row moved on. */
async function recordNoAnswer(
  db: Db,
  c: ClaimedSubmission,
  message: string,
  at: Date,
  next?: Date,
): Promise<boolean> {
  return db.transaction((tx) =>
    settleSubmission(
      tx,
      c.id,
      {
        state: "unknown",
        at,
        nextAttemptAt: next ?? new Date(at.getTime() + retryDelayMs(c.attempts)),
        lastError: message,
      },
      { state: "in_flight", claimedAt: c.claimedAt },
    ),
  );
}

/**
 * Gives up on an upload. `unconfirmed: false` when e-Factura refused it (no
 * draft); left as it was when the outcome is still unknown.
 */
async function recordFailed(
  db: Db,
  ctx: ActorContext,
  c: ClaimedSubmission,
  message: string,
  at: Date,
  unconfirmed?: boolean,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const ok = await settleSubmission(
      tx,
      c.id,
      {
        state: "failed",
        at,
        lastError: message,
        ...(unconfirmed !== undefined ? { postedUnconfirmed: unconfirmed } : {}),
      },
      { state: "in_flight", claimedAt: c.claimedAt },
    );
    if (ok) {
      await recordAudit(tx, ctx, {
        action: "billing.efactura.fail",
        entityType: "invoice",
        entityId: c.invoiceId,
        before: null,
        after: { error: message, attempts: c.attempts },
      });
    }
    return ok;
  });
}

export interface SyncRun {
  outcome: "done" | "not_configured" | "no_answer";
  checked: number;
  signed: number;
  rejected: number;
}

/** Polls e-Factura for drafts made by lift.md until they are signed or rejected. */
export async function syncEFacturaStatuses(
  db: Db,
  ctx: ActorContext,
  deps: Deps,
): Promise<SyncRun> {
  authorize(ctx, UPLOAD);
  const now = (deps.now ?? (() => new Date()))();
  const run: SyncRun = { outcome: "done", checked: 0, signed: 0, rejected: 0 };
  const due = await selectDueChecks(db, now, CHECKS_PER_RUN);
  if (due.length === 0) return run;
  const gateway = await gatewayFor(db, deps);
  if (!gateway) return { ...run, outcome: "not_configured" };
  const later = new Date(now.getTime() + CHECK_EVERY_MS);
  let statuses;
  try {
    statuses = await gateway.getStatuses(due.map((d) => ({ seria: d.seria, number: d.number })));
  } catch {
    await postponeChecks(
      db,
      due.map((d) => d.id),
      new Date(now.getTime() + NO_ANSWER_CHECK_MS),
    );
    return { ...run, outcome: "no_answer" };
  }
  const byRef = new Map(statuses.map((s) => [`${s.seria}/${s.number}`, s.status]));
  const problems = new Map<string, number>();
  for (const d of due) {
    run.checked += 1;
    const status = byRef.get(`${d.seria}/${d.number}`);
    const reason = status === undefined ? undefined : REJECTED[status];
    if (status !== undefined && SIGNED.has(status)) {
      if (await settleStatus(db, ctx, d, "signed", status, null, now)) run.signed += 1;
    } else if (status !== undefined && reason) {
      if (await settleStatus(db, ctx, d, "rejected", status, reason, now)) {
        run.rejected += 1;
        problems.set(d.month, (problems.get(d.month) ?? 0) + 1);
      }
    } else {
      // Still a draft, or not found (checked again later; a vanished draft shows in the list).
      await db.transaction((tx) =>
        settleSubmission(
          tx,
          d.id,
          {
            state: "draft_created",
            at: now,
            nextAttemptAt: later,
            ...(status !== undefined ? { efacturaStatus: status } : {}),
          },
          { state: "draft_created" },
        ),
      );
    }
  }
  if (problems.size > 0) await notifyProblems(db, ctx, problems);
  return run;
}

async function settleStatus(
  db: Db,
  ctx: ActorContext,
  d: { id: string; invoiceId: string; requestedBy: string },
  to: "signed" | "rejected",
  status: number,
  message: string | null,
  at: Date,
): Promise<boolean> {
  return db.transaction(async (tx: Tx) => {
    await lockPeriodsShared(tx);
    const ok = await settleSubmission(
      tx,
      d.id,
      { state: to, at, efacturaStatus: status, lastError: message },
      { state: "draft_created" },
    );
    if (!ok) return false;
    const before = await invoiceStatus(tx, d.invoiceId);
    const live = before === "uploaded";
    if (live) {
      await moveInvoiceVersions(tx, d.invoiceId, "uploaded", to, d.requestedBy, at);
      await setInvoiceStatus(tx, d.invoiceId, ["uploaded"], to, d.requestedBy, at);
    }
    await recordAudit(tx, ctx, {
      action: `billing.efactura.${to}`,
      entityType: "invoice",
      entityId: d.invoiceId,
      before: { status: before },
      after: { status: live ? to : before, efacturaStatus: status },
    });
    return true;
  });
}
