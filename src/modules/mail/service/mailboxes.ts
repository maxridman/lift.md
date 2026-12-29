import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import { type Db, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "@/platform/problem";

import { deleteMailboxLocations } from "../db/locations";
import * as q from "../db/mailboxes";
import { releaseThreads } from "../db/queue";
import {
  type MailboxKind,
  type MailboxStatus,
  type MailProvider,
  OAUTH_CODE_TTL_MS,
} from "../engine/model";
import {
  gatewayErrorCode,
  type GrantedTokens,
  type ImapGateway,
  type MailboxGateway,
  type StaffDirectory,
} from "../ports";
import { MAILBOX_AUTHORIZED, MAILBOX_CONNECTED, MAILBOX_DISCONNECTED } from "./events";
import { ProviderFault, secretContext } from "./mail-client";

/**
 * Connecting mailboxes (ADR-065, ADR-112). A request never calls the
 * provider. Gmail: `startConnect` builds the consent URL (pure) with a sealed state,
 * `completeConnect` (the OAuth callback) only stores the sealed code, and the
 * worker's `runConnect` exchanges it, checks the Google address is the
 * mailbox's own and stores the sealed refresh token. Zoho: `connectZoho`
 * stores an app-specific password sealed, and `runConnect` signs in with it
 * once before keeping it. A personal mailbox is
 * the user's own sign-in address and is seen only by its owner; a shared one
 * is connected by a holder of `mail.inbox.manage` and read by its members.
 * Audit rows carry ids, kinds and statuses, never addresses, tokens or
 * passwords.
 */
export interface ConnectDeps {
  box: SecretBox;
  /** null when Gmail is off (MAIL_GATEWAY). */
  gateway: Pick<MailboxGateway, "authUrl"> | null;
  /** Whether Zoho mailboxes can be connected (MAIL_GATEWAY). */
  zoho?: boolean;
  appUrl: string;
  staff: StaffDirectory;
  now?: () => Date;
}

export interface MailboxView {
  id: string;
  kind: MailboxKind;
  provider: MailProvider;
  address: string;
  displayName: string | null;
  status: MailboxStatus;
  errorCode: string | null;
  lastSyncAt: Date | null;
  version: number;
}

const STATE_CONTEXT = "mail:oauth-state";
const codeContext = (id: string) => `mail:code:${id}`;
export const CALLBACK_PATH = "/api/v1/mail/oauth/callback";

const ENTITY = "mail_mailbox";
const clock = (deps: { now?: () => Date }) => (deps.now ?? (() => new Date()))();
const b64 = (b: Buffer) => b.toString("base64url");

function authorizeAny(ctx: ActorContext, ...permissions: Parameters<typeof can>[1][]) {
  if (!permissions.some((p) => can(ctx, p))) throw new Forbidden(permissions.join("|"));
}

const view = (m: q.MailboxRow): MailboxView => ({
  id: m.id,
  kind: m.kind as MailboxKind,
  provider: m.provider as MailProvider,
  address: m.address,
  displayName: m.displayName,
  status: m.status as MailboxStatus,
  errorCode: m.errorCode,
  lastSyncAt: m.lastSyncAt,
  version: m.version,
});

/** A personal mailbox is its owner's alone; a shared one needs `mail.inbox.manage`. */
function authorizeOn(ctx: ActorContext, m: q.MailboxRow): void {
  if (m.kind === "personal") {
    // Ownership first: someone else's mailbox is "not found", never "forbidden".
    if (ctx.kind !== "user" || m.ownerId !== ctx.userId) throw new NotFound();
    authorize(ctx, "mail.connect");
  } else {
    authorize(ctx, "mail.inbox.manage");
  }
}

interface OAuthState {
  m: string;
  u: string;
  v: string;
  e: number;
}

function sealState(box: SecretBox, state: OAuthState): string {
  const s = box.seal(JSON.stringify(state), STATE_CONTEXT);
  return `${s.keyVersion}.${b64(s.nonce)}.${b64(s.ciphertext)}`;
}

const stateShape = z.object({ m: z.uuid(), u: z.uuid(), v: z.string().min(43), e: z.number() });

function openState(box: SecretBox, token: string, now: Date): OAuthState {
  const invalid = new ValidationFailed([{ path: "state", code: "invalid" }]);
  const [version, nonce, ciphertext, extra] = token.split(".");
  if (!version || !nonce || !ciphertext || extra !== undefined || !/^\d{1,4}$/.test(version)) {
    throw invalid;
  }
  let parsed: OAuthState;
  try {
    const plain = box.open(
      {
        keyVersion: Number(version),
        nonce: Buffer.from(nonce, "base64url"),
        ciphertext: Buffer.from(ciphertext, "base64url"),
      },
      STATE_CONTEXT,
    );
    parsed = stateShape.parse(JSON.parse(plain));
  } catch {
    throw invalid;
  }
  if (parsed.e <= now.getTime()) throw new ValidationFailed([{ path: "state", code: "expired" }]);
  return parsed;
}

const personalSchema = z.object({ kind: z.literal("personal") });
const sharedSchema = z.object({
  kind: z.literal("shared"),
  address: z
    .email()
    .max(254)
    .transform((a) => a.toLowerCase()),
  displayName: z.string().trim().min(1).max(120).optional(),
});
export const startConnectSchema = z.discriminatedUnion("kind", [personalSchema, sharedSchema]);

type ConnectInput = z.output<typeof startConnectSchema>;

/** The user connecting and the address: their own for a personal mailbox, the typed one for a shared. */
async function connector(
  db: Db,
  ctx: ActorContext,
  deps: Pick<ConnectDeps, "staff">,
  data: ConnectInput,
): Promise<{ userId: string; address: string }> {
  authorize(ctx, data.kind === "personal" ? "mail.connect" : "mail.inbox.manage");
  if (ctx.kind !== "user") throw new Forbidden();
  const address =
    data.kind === "personal"
      ? ((await deps.staff.ownEmail(db, ctx))?.toLowerCase() ?? null)
      : data.address;
  if (!address) throw new Conflict("no_email");
  return { userId: ctx.userId, address };
}

/** Makes the mailbox's row in `connecting`, or takes back one that never worked or stopped working. */
async function openConnecting(
  tx: Tx,
  ctx: ActorContext,
  who: { userId: string; address: string; provider: MailProvider },
  data: ConnectInput,
  at: Date,
): Promise<string> {
  const live = await q.selectLiveMailboxByAddress(tx, who.address);
  if (live) {
    const reusable =
      (live.status === "connecting" || live.status === "error") &&
      live.kind === data.kind &&
      (live.kind === "shared" || live.ownerId === who.userId);
    if (!reusable) throw new Conflict("mailbox_connected");
    // Its mail was copied from elsewhere: disconnecting it first keeps the two apart.
    if (live.provider !== who.provider) throw new Conflict("mailbox_other_provider");
    const updated = await q.updateMailbox(tx, live.id, live.version, {
      status: "connecting",
      errorCode: null,
    });
    if (!updated) throw new Conflict("stale_mailbox");
    // A code left by a lost worker job would refuse the new consent.
    await q.deleteOauthCodesFor(tx, live.id);
    await recordAudit(tx, ctx, {
      action: "mail.mailbox.reconnect",
      entityType: ENTITY,
      entityId: live.id,
      before: { status: live.status },
      after: { status: "connecting" },
    });
    return live.id;
  }
  const id = newId();
  await q.insertMailbox(tx, {
    id,
    kind: data.kind,
    provider: who.provider,
    address: who.address,
    ownerId: data.kind === "personal" ? who.userId : null,
    displayName: data.kind === "shared" ? (data.displayName ?? null) : null,
    status: "connecting",
    connectedBy: who.userId,
    connectedAt: at,
  });
  await recordAudit(tx, ctx, {
    action: "mail.mailbox.connect",
    entityType: ENTITY,
    entityId: id,
    before: null,
    after: { kind: data.kind, provider: who.provider, status: "connecting" },
  });
  return id;
}

/** Another live personal mailbox of this user (a changed sign-in address). */
function refuseSecondMailbox(error: unknown): never {
  if (postgresError(error)?.code === "23505") throw new Conflict("mailbox_connected");
  throw error;
}

/** Stores what the worker connects with, sealed, and queues `mail.connect`. */
async function queueConnect(
  tx: Tx,
  ctx: ActorContext,
  box: SecretBox,
  row: { mailboxId: string; userId: string; secret: object },
  at: Date,
): Promise<void> {
  const codeId = newId();
  await q.insertOauthCode(tx, {
    id: codeId,
    mailboxId: row.mailboxId,
    userId: row.userId,
    sealed: box.seal(JSON.stringify(row.secret), codeContext(codeId)),
    expiresAt: new Date(at.getTime() + OAUTH_CODE_TTL_MS),
  });
  await recordAudit(tx, ctx, {
    action: "mail.mailbox.authorize",
    entityType: ENTITY,
    entityId: row.mailboxId,
    before: null,
    after: { status: "connecting" },
  });
  await emit(tx, ctx, {
    type: MAILBOX_AUTHORIZED,
    aggregateType: "mail_mailbox",
    aggregateId: row.mailboxId,
    payload: { mailboxId: row.mailboxId, codeId },
  });
}

const password = z.string().trim().min(1).max(200);
export const connectZohoSchema = z.discriminatedUnion("kind", [
  personalSchema.extend({ password }),
  sharedSchema.extend({ password }),
]);

/**
 * Connects a Zoho mailbox with an app-specific password made there: seals it
 * for the worker, which signs in and only then keeps it.
 */
export async function connectZoho(
  db: Db,
  ctx: ActorContext,
  deps: Pick<ConnectDeps, "box" | "zoho" | "staff" | "now">,
  input: z.input<typeof connectZohoSchema>,
): Promise<{ mailboxId: string }> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.manage");
  const data = connectZohoSchema.parse(input);
  const who = await connector(db, ctx, deps, data);
  if (!deps.zoho) throw new Conflict("mail_off");
  const at = clock(deps);
  const mailboxId = await db
    .transaction(async (tx) => {
      const id = await openConnecting(tx, ctx, { ...who, provider: "zoho" }, data, at);
      const secret = { password: data.password };
      await queueConnect(tx, ctx, deps.box, { mailboxId: id, userId: who.userId, secret }, at);
      return id;
    })
    .catch(refuseSecondMailbox);
  return { mailboxId };
}

/**
 * Starts connecting a mailbox: makes (or reuses, after an error) its row in
 * `connecting` and returns Google's consent URL. Nothing leaves the server.
 */
export async function startConnect(
  db: Db,
  ctx: ActorContext,
  deps: ConnectDeps,
  input: z.input<typeof startConnectSchema>,
): Promise<{ mailboxId: string; url: string }> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.manage");
  const data = startConnectSchema.parse(input);
  const who = await connector(db, ctx, deps, data);
  if (!deps.gateway) throw new Conflict("mail_off");
  const at = clock(deps);
  const mailboxId = await db
    .transaction((tx) => openConnecting(tx, ctx, { ...who, provider: "gmail" }, data, at))
    .catch(refuseSecondMailbox);

  const verifier = b64(randomBytes(32));
  const state = sealState(deps.box, {
    m: mailboxId,
    u: who.userId,
    v: verifier,
    e: at.getTime() + OAUTH_CODE_TTL_MS,
  });
  const url = deps.gateway.authUrl({
    state,
    codeChallenge: b64(createHash("sha256").update(verifier).digest()),
    redirectUri: `${new URL(deps.appUrl).origin}${CALLBACK_PATH}`,
    loginHint: who.address,
  });
  return { mailboxId, url };
}

export const completeConnectSchema = z.object({
  state: z.string().min(10).max(2000),
  code: z.string().min(1).max(2000).optional(),
  error: z.string().max(200).optional(),
});

/**
 * The OAuth callback: checks the sealed state belongs to this user and is
 * fresh, then stores the code sealed and queues `mail.connect`. A refusal on
 * Google's screen marks the mailbox `error` (`consent_denied`).
 */
export async function completeConnect(
  db: Db,
  ctx: ActorContext,
  deps: Omit<ConnectDeps, "gateway" | "staff">,
  input: z.input<typeof completeConnectSchema>,
): Promise<{ mailboxId: string; status: "connecting" | "error" }> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.manage");
  const data = completeConnectSchema.parse(input);
  const at = clock(deps);
  const state = openState(deps.box, data.state, at);
  if (ctx.kind !== "user" || state.u !== ctx.userId) throw new NotFound();

  return db.transaction(async (tx) => {
    const m = await q.lockMailbox(tx, state.m);
    if (!m) throw new NotFound();
    authorizeOn(ctx, m);
    if (m.status !== "connecting") throw new Conflict("not_connecting");
    // One authorization per consent: a replayed redirect adds nothing.
    if (await q.hasPendingCode(tx, m.id)) throw new Conflict("already_authorized");
    if (!data.code) {
      const updated = await q.updateMailbox(tx, m.id, m.version, {
        status: "error",
        errorCode: "consent_denied",
      });
      if (!updated) throw new Conflict("stale_mailbox");
      await recordAudit(tx, ctx, {
        action: "mail.mailbox.consent_denied",
        entityType: ENTITY,
        entityId: m.id,
        before: { status: m.status },
        after: { status: "error" },
      });
      return { mailboxId: m.id, status: "error" as const };
    }
    const secret = {
      code: data.code,
      verifier: state.v,
      redirectUri: `${new URL(deps.appUrl).origin}${CALLBACK_PATH}`,
    };
    await queueConnect(tx, ctx, deps.box, { mailboxId: m.id, userId: ctx.userId, secret }, at);
    return { mailboxId: m.id, status: "connecting" as const };
  });
}

export interface WorkerDeps {
  box: SecretBox;
  /** The providers this environment reaches. */
  gateway: MailboxGateway | null;
  imap?: ImapGateway | null;
  now?: () => Date;
}

const codeShape = z.object({
  code: z.string(),
  verifier: z.string(),
  redirectUri: z.string(),
});

const passwordShape = z.object({ password: z.string() });

type ConnectOutcome = "connected" | "gone" | "failed";

/** What proved to open the mailbox, and how to give it up again. */
interface Proven {
  secret: string;
  scope: string;
  revoke: () => Promise<void>;
}

/** Exchanges the code with Google and checks both the ID token and the Gmail profile name the address. */
async function proveGmail(
  gateway: MailboxGateway | null,
  address: string,
  opened: unknown,
): Promise<Proven> {
  if (!gateway) throw new ProviderFault("unavailable");
  const { code, verifier, redirectUri } = codeShape.parse(opened);
  const granted: GrantedTokens = await gateway.exchangeCode(code, verifier, redirectUri);
  const revoke = () => gateway.revoke(granted.refreshToken).catch(() => undefined);
  try {
    if (granted.email !== address) throw new AddressMismatch();
    if ((await gateway.forMailbox(granted.refreshToken).profile()).email !== address) {
      throw new AddressMismatch();
    }
  } catch (error) {
    await revoke();
    throw error;
  }
  return { secret: granted.refreshToken, scope: granted.scope, revoke };
}

class AddressMismatch extends Error {}

/** Signs in to Zoho's reading and sending servers as the address itself. */
async function proveZoho(
  imap: ImapGateway | null | undefined,
  address: string,
  opened: unknown,
): Promise<Proven> {
  if (!imap) throw new ProviderFault("unavailable");
  const { password: secret } = passwordShape.parse(opened);
  const session = imap.open({ address, password: secret });
  try {
    await session.verify();
  } finally {
    await session.close();
  }
  // Nothing to give up at Zoho: only its owner can delete an app password there.
  return { secret, scope: "imap smtp", revoke: async () => undefined };
}

/**
 * Worker job `mail.connect`: takes the stored code or password once, proves it
 * opens the mailbox with this address, and stores the lasting secret sealed.
 */
export async function runConnect(
  db: Db,
  ctx: ActorContext,
  deps: WorkerDeps,
  input: { codeId: string },
): Promise<ConnectOutcome> {
  authorize(ctx, "mail.connect");
  const { codeId } = z.object({ codeId: z.uuid() }).parse(input);
  const at = clock(deps);
  const row = await q.takeOauthCode(db, codeId);
  if (!row) return "gone";
  const m = await q.selectMailbox(db, row.mailboxId);
  if (!m || m.status !== "connecting") return "gone";

  const fail = async (code: string): Promise<ConnectOutcome> => {
    await db.transaction(async (tx) => {
      const current = await q.lockMailbox(tx, m.id);
      if (!current || current.status !== "connecting") return;
      await q.updateMailbox(tx, m.id, current.version, { status: "error", errorCode: code });
      await recordAudit(tx, ctx, {
        action: "mail.mailbox.connect_failed",
        entityType: ENTITY,
        entityId: m.id,
        before: { status: "connecting" },
        after: { status: "error", errorCode: code },
      });
    });
    return "failed";
  };

  if (row.expiresAt <= at) return fail("code_expired");
  const opened: unknown = JSON.parse(
    deps.box.open(
      { ciphertext: row.ciphertext, nonce: row.nonce, keyVersion: row.keyVersion },
      codeContext(row.id),
    ),
  );

  let proven: Proven;
  try {
    const address = m.address.toLowerCase();
    proven =
      m.provider === "zoho"
        ? await proveZoho(deps.imap, address, opened)
        : await proveGmail(deps.gateway, address, opened);
  } catch (error) {
    // What was stored is taken and works once: no retry, the user connects
    // again (the screen shows the error).
    return fail(
      error instanceof AddressMismatch
        ? "address_mismatch"
        : (gatewayErrorCode(error) ?? "unavailable"),
    );
  }

  const stored = await db.transaction(async (tx) => {
    const current = await q.lockMailbox(tx, m.id);
    if (!current || current.status !== "connecting") return false;
    await q.upsertSecret(tx, {
      mailboxId: m.id,
      sealed: deps.box.seal(proven.secret, secretContext(m.id)),
      scope: proven.scope,
      at,
    });
    await q.updateMailbox(tx, m.id, current.version, { status: "active", errorCode: null });
    await recordAudit(tx, ctx, {
      action: "mail.mailbox.connected",
      entityType: ENTITY,
      entityId: m.id,
      before: { status: "connecting" },
      after: { status: "active" },
    });
    await emit(tx, ctx, {
      type: MAILBOX_CONNECTED,
      aggregateType: "mail_mailbox",
      aggregateId: m.id,
      payload: { mailboxId: m.id },
    });
    return true;
  });
  if (!stored) {
    // Disconnected while the provider answered: a new token must not stay valid.
    await proven.revoke();
    return "gone";
  }
  return "connected";
}

const idSchema = z.object({ mailboxId: z.uuid() });

/**
 * Disconnects a mailbox. The worker then revokes and deletes Google's token
 * (`mail.revoke`); a Zoho password can't be revoked, so it is deleted at once.
 */
export async function disconnectMailbox(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date },
  input: z.input<typeof idSchema>,
): Promise<MailboxView> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.manage");
  const { mailboxId } = idSchema.parse(input);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const m = await q.lockMailbox(tx, mailboxId);
    if (!m || m.status === "disconnected") throw new NotFound();
    authorizeOn(ctx, m);
    const updated = await q.updateMailbox(tx, m.id, m.version, {
      status: "disconnected",
      disconnectedAt: at,
      errorCode: null,
    });
    if (!updated) throw new Conflict("stale_mailbox");
    await q.deleteOauthCodesFor(tx, m.id);
    if (m.provider === "zoho") await q.deleteSecret(tx, m.id);
    await recordAudit(tx, ctx, {
      action: "mail.mailbox.disconnect",
      entityType: ENTITY,
      entityId: m.id,
      before: { status: m.status },
      after: { status: "disconnected" },
    });
    await emit(tx, ctx, {
      type: MAILBOX_DISCONNECTED,
      aggregateType: "mail_mailbox",
      aggregateId: m.id,
      payload: { mailboxId: m.id },
    });
    return view(updated);
  });
}

/**
 * Worker job `mail.revoke`: revokes the token at Google (an invalid one counts)
 * and deletes it. A Zoho mailbox has no secret left by now (the screen asks its
 * owner to delete the password at Zoho too); only the places of its mail go.
 */
export async function runRevoke(
  db: Db,
  ctx: ActorContext,
  deps: Omit<WorkerDeps, "now">,
  input: z.input<typeof idSchema>,
): Promise<"revoked" | "none"> {
  authorize(ctx, "mail.connect");
  const { mailboxId } = idSchema.parse(input);
  const m = await q.selectMailbox(db, mailboxId);
  if (!m || m.status !== "disconnected") return "none";
  if (m.provider === "zoho") {
    await deleteMailboxLocations(db, mailboxId);
    return "none";
  }
  const sealed = await q.selectSecret(db, mailboxId);
  if (!sealed) return "none";
  if (!deps.gateway) throw new ProviderFault("unavailable");
  await deps.gateway.revoke(deps.box.open(sealed, secretContext(mailboxId)));
  await db.transaction(async (tx) => {
    await q.deleteSecret(tx, mailboxId);
    await recordAudit(tx, ctx, {
      action: "mail.mailbox.revoked",
      entityType: ENTITY,
      entityId: mailboxId,
      before: null,
      after: { tokenDeleted: true },
    });
  });
  return "revoked";
}

const pauseSchema = idSchema.extend({ paused: z.boolean(), version: z.number().int().min(1) });

/** Pauses or resumes syncing (the token stays). */
export async function setMailboxPaused(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof pauseSchema>,
): Promise<MailboxView> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.manage");
  const data = pauseSchema.parse(input);
  return db.transaction(async (tx) => {
    const m = await q.selectMailbox(tx, data.mailboxId);
    if (!m || m.status === "disconnected") throw new NotFound();
    authorizeOn(ctx, m);
    const from = data.paused ? "active" : "paused";
    if (m.status !== from) throw new Conflict("wrong_status");
    const updated = await q.updateMailbox(tx, m.id, data.version, {
      status: data.paused ? "paused" : "active",
    });
    if (!updated) throw new Conflict("stale_mailbox");
    await recordAudit(tx, ctx, {
      action: data.paused ? "mail.mailbox.pause" : "mail.mailbox.resume",
      entityType: ENTITY,
      entityId: m.id,
      before: { status: m.status },
      after: { status: updated.status },
    });
    return view(updated);
  });
}

/** The user's own personal mailbox and the shared inboxes they are a member of. */
export async function listMyMailboxes(db: Db, ctx: ActorContext): Promise<MailboxView[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  if (ctx.kind !== "user") return [];
  const rows = await q.selectMailboxesOf(db, ctx.userId);
  return rows
    .filter((m) => (m.kind === "personal" ? can(ctx, "mail.connect") : can(ctx, "mail.inbox.read")))
    .map(view);
}

export interface SharedInboxView extends MailboxView {
  memberIds: string[];
}

/** Shared inboxes with their members (Administration > Shared Inboxes). */
export async function listSharedInboxes(db: Db, ctx: ActorContext): Promise<SharedInboxView[]> {
  authorize(ctx, "mail.inbox.manage");
  const rows = await q.selectSharedMailboxes(db);
  const members = await q.selectMembers(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    ...view(r),
    memberIds: members.filter((x) => x.mailboxId === r.id).map((x) => x.userId),
  }));
}

const memberSchema = idSchema.extend({ userId: z.uuid() });

/** Adds a member to a shared inbox (idempotent). */
export async function addInboxMember(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date },
  input: z.input<typeof memberSchema>,
): Promise<{ added: boolean }> {
  authorize(ctx, "mail.inbox.manage");
  const data = memberSchema.parse(input);
  if (ctx.kind !== "user") throw new Forbidden();
  const userId = ctx.userId;
  return db
    .transaction(async (tx) => {
      const m = await q.selectMailbox(tx, data.mailboxId);
      if (!m || m.kind !== "shared" || m.status === "disconnected") throw new NotFound();
      const added = await q.insertMember(tx, {
        mailboxId: m.id,
        userId: data.userId,
        addedBy: userId,
        addedAt: clock(deps),
      });
      if (added) {
        await recordAudit(tx, ctx, {
          action: "mail.inbox.member_add",
          entityType: ENTITY,
          entityId: m.id,
          before: null,
          after: { userId: data.userId },
        });
      }
      return { added };
    })
    .catch((error: unknown) => {
      if (postgresError(error)?.code === "23503") {
        throw new ValidationFailed([{ path: "userId", code: "unknown" }]);
      }
      throw error;
    });
}

/** Removes a member from a shared inbox. */
export async function removeInboxMember(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof memberSchema>,
): Promise<{ removed: boolean }> {
  authorize(ctx, "mail.inbox.manage");
  const data = memberSchema.parse(input);
  return db.transaction(async (tx) => {
    const m = await q.selectMailbox(tx, data.mailboxId);
    if (!m || m.kind !== "shared") throw new NotFound();
    const removed = await q.deleteMember(tx, m.id, data.userId);
    if (removed) {
      const released = await releaseThreads(tx, m.id, data.userId);
      await recordAudit(tx, ctx, {
        action: "mail.inbox.member_remove",
        entityType: ENTITY,
        entityId: m.id,
        before: { userId: data.userId },
        after: { conversationsReleased: released },
      });
    }
    return { removed };
  });
}

/** Worker sweep: OAuth codes nobody exchanged (the callback was never followed up). */
export async function sweepExpiredOauthCodes(db: Db, now: Date = new Date()): Promise<number> {
  return q.deleteExpiredOauthCodes(db, now);
}
