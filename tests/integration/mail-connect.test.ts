import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { oauthCallback } from "../../src/app/api/v1/mail/oauth/handlers";
import { createFakeGmail, type FakeGmail } from "../../src/integrations/gmail/fake";
import { getOwnEmail } from "../../src/modules/identity";
import {
  addInboxMember,
  completeConnect,
  type ConnectDeps,
  disconnectMailbox,
  listMyMailboxes,
  listSharedInboxes,
  MAILBOX_AUTHORIZED,
  removeInboxMember,
  runConnect,
  runRevoke,
  setMailboxPaused,
  startConnect,
} from "../../src/modules/mail";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M9 phase 2 (ADR-065): connecting Gmail mailboxes on the fake. The request
 * side only builds URLs and stores a sealed code; the worker exchanges it and
 * requires Google's address to be the mailbox's own. A personal mailbox is
 * its owner's alone; shared inboxes are managed by `mail.inbox.manage`.
 */
describeWithDb("mail: connecting mailboxes", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let gmail: FakeGmail;
  let deps: ConnectDeps;
  let ana: UserActor;
  let ion: UserActor;
  let admin: UserActor;
  const box = createSecretBox(new Map([[1, randomBytes(32)]]));
  const worker = systemActor("worker:mail", ["mail.connect"], { requestId: newId() });
  const appUrl = "https://crm.lift.md";

  const actor = (userId: string, permissions: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "sales",
    permissions: new Set(permissions),
    requestId: newId(),
  });
  const OFFICE: PermissionCode[] = ["identity.self.manage", "mail.connect", "mail.inbox.read"];

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    ana = actor(await createUser(db, { email: "Ana@lift.md" }), OFFICE);
    ion = actor(await createUser(db, { email: "ion@lift.md" }), OFFICE);
    admin = actor(await createUser(db, { role: "admin", email: "boss@lift.md" }), PERMISSION_CODES);
    gmail = createFakeGmail();
    deps = {
      box,
      gateway: gmail,
      appUrl,
      staff: { ownEmail: (d, c) => getOwnEmail(d as NodePgDatabase, c) },
    };
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const workerDeps = () => ({ box, gateway: gmail });

  /** Follows the consent URL like a browser: the fake sends it straight back. */
  async function connect(user: UserActor, input: Parameters<typeof startConnect>[3]) {
    const { mailboxId, url } = await startConnect(db, user, deps, input);
    const back = new URL(url);
    expect(back.origin + back.pathname).toBe(`${appUrl}/api/v1/mail/oauth/callback`);
    const done = await completeConnect(db, user, deps, {
      state: back.searchParams.get("state")!,
      code: back.searchParams.get("code")!,
    });
    return { mailboxId, done, url: back };
  }

  async function lastCodeId(mailboxId: string): Promise<string> {
    const { rows } = await db.execute<{ code_id: string }>(sql`
      SELECT payload->>'codeId' AS code_id FROM platform.outbox
       WHERE event_type = ${MAILBOX_AUTHORIZED} AND aggregate_id = ${mailboxId}
       ORDER BY occurred_at DESC, event_id DESC LIMIT 1`);
    return rows[0]!.code_id;
  }

  it("connects a personal mailbox at the user's own address, through the worker", async () => {
    const { mailboxId, done } = await connect(ana, { kind: "personal" });
    expect(done).toEqual({ mailboxId, status: "connecting" });
    const [pending] = await listMyMailboxes(db, ana);
    expect(pending).toMatchObject({ address: "ana@lift.md", status: "connecting" });

    const codeId = await lastCodeId(mailboxId);
    expect(await runConnect(db, worker, workerDeps(), { codeId })).toBe("connected");
    const [active] = await listMyMailboxes(db, ana);
    expect(active).toMatchObject({ id: mailboxId, status: "active", errorCode: null });

    // The token is stored sealed, never in clear.
    const { rows } = await db.execute<{ ciphertext: Buffer }>(
      sql`SELECT ciphertext FROM mail.mailbox_secret WHERE mailbox_id = ${mailboxId}`,
    );
    expect(rows[0]!.ciphertext.toString("utf8")).not.toContain("rt:ana@lift.md");
    // A repeated job finds the code gone.
    expect(await runConnect(db, worker, workerDeps(), { codeId })).toBe("gone");
  });

  it("keeps a personal mailbox to its owner, not even a Global Admin sees or changes it", async () => {
    const [mine] = await listMyMailboxes(db, ana);
    expect(await listMyMailboxes(db, ion)).toEqual([]);
    expect(await listMyMailboxes(db, admin)).toEqual([]);
    await expect(disconnectMailbox(db, ion, {}, { mailboxId: mine!.id })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(disconnectMailbox(db, admin, {}, { mailboxId: mine!.id })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("lets a user start again when a code was left behind by a lost job", async () => {
    const dan = actor(await createUser(db, { email: "dan@lift.md" }), OFFICE);
    const first = await connect(dan, { kind: "personal" });
    expect(first.done.status).toBe("connecting");
    // The worker never ran; a fresh consent must not be refused.
    const second = await connect(dan, { kind: "personal" });
    expect(second.mailboxId).toBe(first.mailboxId);
    expect(second.done).toEqual({ mailboxId: first.mailboxId, status: "connecting" });
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM mail.oauth_code WHERE mailbox_id = ${first.mailboxId}`,
    );
    expect(rows[0]!.n).toBe(1);
  });

  it("refuses a Google account that isn't the mailbox's address and revokes its token", async () => {
    const { url } = await startConnect(db, ion, deps, { kind: "personal" });
    const state = new URL(url).searchParams.get("state")!;
    // The user picked another Google account on the consent screen.
    const done = await completeConnect(db, ion, deps, {
      state,
      code: "fake:someone-else@lift.md",
    });
    expect(
      await runConnect(db, worker, workerDeps(), { codeId: await lastCodeId(done.mailboxId) }),
    ).toBe("failed");
    const [m] = await listMyMailboxes(db, ion);
    expect(m).toMatchObject({ status: "error", errorCode: "address_mismatch" });
    expect(gmail.revoked).toContain("rt:someone-else@lift.md");
  });

  it("refuses a state from another user, a forged or stale one, and records a refusal on Google's screen", async () => {
    const { url } = await startConnect(db, ion, deps, { kind: "personal" });
    const state = new URL(url).searchParams.get("state")!;
    await expect(completeConnect(db, ana, deps, { state, code: "fake:x" })).rejects.toMatchObject({
      code: "not_found",
    });
    const forged = `${state.slice(0, -4)}${state.endsWith("AAAA") ? "BBBB" : "AAAA"}`;
    await expect(
      completeConnect(db, ion, deps, { state: forged, code: "fake:x" }),
    ).rejects.toMatchObject({ code: "validation" });
    const later = { ...deps, now: () => new Date(Date.now() + 11 * 60_000) };
    await expect(completeConnect(db, ion, later, { state, code: "fake:x" })).rejects.toMatchObject({
      code: "validation",
    });
    expect(await completeConnect(db, ion, deps, { state, error: "access_denied" })).toMatchObject({
      status: "error",
    });
    const [m] = await listMyMailboxes(db, ion);
    expect(m).toMatchObject({ status: "error", errorCode: "consent_denied" });
  });

  it("pauses, resumes and disconnects; the worker then revokes and deletes the token", async () => {
    const [m] = await listMyMailboxes(db, ana);
    const paused = await setMailboxPaused(db, ana, {
      mailboxId: m!.id,
      paused: true,
      version: m!.version,
    });
    expect(paused.status).toBe("paused");
    const resumed = await setMailboxPaused(db, ana, {
      mailboxId: m!.id,
      paused: false,
      version: paused.version,
    });
    expect(resumed.status).toBe("active");
    await disconnectMailbox(db, ana, {}, { mailboxId: m!.id });
    expect(await runRevoke(db, worker, workerDeps(), { mailboxId: m!.id })).toBe("revoked");
    expect(gmail.revoked).toContain("rt:ana@lift.md");
    const { rows } = await db.execute(
      sql`SELECT 1 FROM mail.mailbox_secret WHERE mailbox_id = ${m!.id}`,
    );
    expect(rows).toHaveLength(0);
    expect(await listMyMailboxes(db, ana)).toEqual([]);
    // Connecting again makes a new mailbox row; the old one stays as history.
    const again = await connect(ana, { kind: "personal" });
    expect(again.mailboxId).not.toBe(m!.id);
  });

  it("lets mail.inbox.manage connect a shared inbox and choose its members", async () => {
    const { mailboxId } = await connect(admin, {
      kind: "shared",
      address: "Office@lift.md",
      displayName: "Office",
    });
    await runConnect(db, worker, workerDeps(), { codeId: await lastCodeId(mailboxId) });
    await expect(
      startConnect(db, ana, deps, { kind: "shared", address: "service@lift.md" }),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(await addInboxMember(db, admin, {}, { mailboxId, userId: ion.userId })).toEqual({
      added: true,
    });
    expect(await addInboxMember(db, admin, {}, { mailboxId, userId: ion.userId })).toEqual({
      added: false,
    });
    const [shared] = await listSharedInboxes(db, admin);
    expect(shared).toMatchObject({
      address: "office@lift.md",
      status: "active",
      memberIds: [ion.userId],
    });
    expect((await listMyMailboxes(db, ion)).map((m) => m.address)).toContain("office@lift.md");
    expect((await listMyMailboxes(db, ana)).map((m) => m.address)).not.toContain("office@lift.md");

    expect(await removeInboxMember(db, admin, { mailboxId, userId: ion.userId })).toEqual({
      removed: true,
    });
    expect((await listMyMailboxes(db, ion)).map((m) => m.address)).not.toContain("office@lift.md");
    await expect(
      startConnect(db, admin, deps, { kind: "shared", address: "office@lift.md" }),
    ).rejects.toMatchObject({ code: "mailbox_connected" });
  });

  it("handles Google's redirect without calling Google, and never echoes the code", async () => {
    const { url } = await startConnect(db, ion, deps, { kind: "personal" });
    const back = new URL(url);
    const untouchable = new Proxy(gmail, {
      get(target, key) {
        if (key === "exchangeCode" || key === "forMailbox" || key === "revoke") {
          throw new Error("the callback called Google");
        }
        return Reflect.get(target, key) as unknown;
      },
    });
    const handler = oauthCallback(db, { ...deps, gateway: untouchable });
    const response = await handler(new Request(back.toString()), ion);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${appUrl}/mail/accounts?result=connecting`);
    const replay = await handler(new Request(back.toString()), ion);
    expect(replay.headers.get("location")).toBe(
      `${appUrl}/mail/accounts?result=already_authorized`,
    );
    const junk = await handler(new Request(`${appUrl}/api/v1/mail/oauth/callback?state=x`), ion);
    expect(junk.headers.get("location")).toBe(`${appUrl}/mail/accounts?result=validation`);
  });

  it("audits connections without addresses or tokens", async () => {
    const { rows } = await db.execute<{ body: string }>(sql`
      SELECT coalesce(before::text, '') || coalesce(after::text, '') AS body
        FROM audit.audit_log WHERE entity_type = 'mail_mailbox'`);
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) expect(r.body).not.toMatch(/@|rt:/);
  });
});
