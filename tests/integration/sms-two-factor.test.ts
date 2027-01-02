import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeSms } from "../../src/integrations/smsmd/fake";
import { getMyCodeSettings, updateUser } from "../../src/modules/identity";
import { type Auth, createAuth, SMS_CODES_PER_HOUR } from "../../src/modules/identity/auth/config";
import { issueSetPasswordLink } from "../../src/modules/identity/auth/set-password";
import {
  deliver,
  requestAuthSms,
  saveSmsSettings,
  smsAvailable,
} from "../../src/modules/notifications";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Phase 5 (ADR-069): sign-in codes by SMS through sms.md, offered to everyone
 * whose phone is in the CRM (Max 2027-01-02). Email stays the default and the
 * fallback; the sms.md token is sealed and never audited.
 */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const PASSWORD = "Correct horse battery 7";
const TOKEN = "smsmd_token_0123456789abcdef";

describeWithDb("sign-in codes by SMS", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let auth: Auth;
  let ipCounter = 0;
  const mailer = { send: async () => undefined };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    auth = createAuth({ db, secret: randomBytes(32).toString("hex"), appUrl: APP_URL, box });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  function call(path: string, body?: unknown, cookie?: string): Promise<Response> {
    ipCounter += 1;
    return auth.handler(
      new Request(`${APP_URL}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: APP_URL,
          "x-forwarded-for": `10.9.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`,
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  const actor = (userId: string, permissions: PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "accounting",
    permissions: new Set(permissions),
    requestId: newId(),
  });
  const me = (userId: string) => actor(userId, ["identity.self.manage"]);

  /** The newest delivery to `recipient`, opened as the worker would. */
  async function last(recipient: string) {
    const { rows } = await db.execute<{
      id: string;
      template: string;
      channel: string;
      secret_ciphertext: Buffer;
      secret_nonce: Buffer;
      secret_key_version: number;
    }>(sql`SELECT id, template, channel, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery WHERE recipient = ${recipient}
            ORDER BY created_at DESC, id DESC LIMIT 1`);
    const row = rows[0];
    if (!row) return undefined;
    const secret = JSON.parse(
      box.open(
        {
          ciphertext: row.secret_ciphertext,
          nonce: row.secret_nonce,
          keyVersion: row.secret_key_version,
        },
        `delivery:${row.id}`,
      ),
    ) as { code?: string; link?: string };
    return { id: row.id, template: row.template, channel: row.channel, secret };
  }

  async function withPhone(role: "accounting" | "technician" = "accounting") {
    const userId = await createUser(db, { role });
    const phone = `+3736${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    return { userId, phone };
  }

  async function confirmed(userId: string) {
    const { rows } = await db.execute<{ verified: boolean }>(
      sql`SELECT phone_number_verified AS verified FROM identity."user" WHERE id = ${userId}`,
    );
    return rows[0]!.verified;
  }

  /** Sets the user's password through the emailed link, then signs in up to the code step. */
  async function signInToCode(userId: string, email: string): Promise<string> {
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ro" },
      { box, appUrl: APP_URL },
    );
    const token = new URL((await last(email))!.secret.link!).searchParams.get("token")!;
    expect((await call("/reset-password", { token, newPassword: PASSWORD })).status).toBe(200);
    const signIn = await call("/sign-in/email", { email, password: PASSWORD });
    return signIn.headers
      .getSetCookie()
      .map((c) => c.split(";")[0]!)
      .find((c) => c.startsWith("lift.two_factor="))!;
  }

  it("forgets that a phone was confirmed when the number changes", async () => {
    const { userId } = await withPhone();
    await db.execute(
      sql`UPDATE identity."user" SET phone_number_verified = true WHERE id = ${userId}`,
    );
    await db.execute(
      sql`UPDATE identity."user" SET phone_number = '+37379000001' WHERE id = ${userId}`,
    );
    expect(await confirmed(userId)).toBe(false);
  });

  it("needs an sms.md account first; the token is sealed and kept out of the audit", async () => {
    expect(await smsAvailable(db)).toBe(false);
    // A phone alone is not enough: without the account the code page offers no SMS.
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555122";
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    const pending = await signInToCode(userId, email);
    const sent = await call("/two-factor/send-otp?via=sms", {}, pending);
    expect(await sent.json()).toMatchObject({ channel: "email", smsBackup: false });
    expect(await last(phone)).toBeUndefined();

    const adminId = await createUser(db, { role: "admin" });
    await expect(
      saveSmsSettings(db, me(adminId), { token: TOKEN, sender: "LIFTMD" }, { box }),
    ).rejects.toThrow(Forbidden);
    await expect(
      saveSmsSettings(
        db,
        actor(adminId, ["admin.integrations.manage"]),
        { token: "", sender: "LIFTMD" },
        { box },
      ),
    ).rejects.toThrow(Conflict);
    await saveSmsSettings(
      db,
      actor(adminId, ["admin.integrations.manage"]),
      { token: TOKEN, sender: "LIFTMD" },
      { box },
    );
    expect(await smsAvailable(db)).toBe(true);
    const { rows } = await db.execute<{ text: string }>(
      sql`SELECT row_to_json(a)::text AS text FROM audit.audit_log a
           WHERE entity_id = 'smsmd'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text).not.toContain(TOKEN);
    const stored = await db.execute<{ text: string }>(
      sql`SELECT row_to_json(c)::text AS text FROM platform.integration_credential c WHERE provider = 'smsmd'`,
    );
    expect(stored.rows[0]!.text).not.toContain(TOKEN);
  });

  it("tells the profile where codes go, and that a technician needs none", async () => {
    const office = await withPhone();
    expect(await getMyCodeSettings(db, me(office.userId))).toEqual({
      required: true,
      phone: office.phone,
      smsAvailable: true,
    });
    const field = await withPhone("technician");
    expect((await getMyCodeSettings(db, me(field.userId))).required).toBe(false);
  });

  it("offers no SMS to a user without a phone, even when asked with `?via=sms`", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const pending = await signInToCode(userId, email);
    const sent = await call("/two-factor/send-otp?via=sms", {}, pending);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ channel: "email", smsBackup: false });
    expect(await last(email)).toMatchObject({
      template: "identity.two_factor_code",
      channel: "email",
    });
  });

  it("sends the sign-in code by email, by SMS on `?via=sms` to an unconfirmed phone, through the worker", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555123";
    // Entered by an admin, never confirmed by the user (Max 2027-01-02).
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    const pending = await signInToCode(userId, email);
    // Email first (Max 2026-12-14); the page names the channel, masked.
    const emailSent = await call("/two-factor/send-otp", {}, pending);
    expect(emailSent.status).toBe(200);
    expect(await emailSent.json()).toEqual({
      status: true,
      channel: "email",
      to: `${email.slice(0, 1)}***@lift.local`,
      smsBackup: true,
    });
    const firstByEmail = (await last(email))!;
    expect(firstByEmail).toMatchObject({ template: "identity.two_factor_code", channel: "email" });

    // "No email code? Send it by SMS".
    const smsSent = await call("/two-factor/send-otp?via=sms", {}, pending);
    expect(smsSent.status).toBe(200);
    expect(await smsSent.json()).toEqual({
      status: true,
      channel: "sms",
      to: "••• 23",
      smsBackup: true,
    });
    const bySms = (await last(phone))!;
    expect(bySms).toMatchObject({ template: "identity.two_factor_code", channel: "sms" });

    const againByEmail = await call("/two-factor/send-otp", {}, pending);
    expect(againByEmail.status).toBe(200);
    const byEmail = (await last(email))!;
    expect(byEmail).toMatchObject({ template: "identity.two_factor_code", channel: "email" });

    // The worker sends the SMS through the stored account and sender name.
    const sms = createFakeSms();
    const outcome = await deliver(
      db,
      { mailer, box, sms: sms.factory },
      { eventId: newId(), deliveryId: bySms.id, retryCount: 0, retryLimit: 5 },
    );
    expect(outcome).toBe("sent");
    expect(sms.sent).toHaveLength(1);
    expect(sms.sent[0]).toMatchObject({ to: phone, sender: "LIFTMD" });
    expect(sms.sent[0]!.text).toContain(bySms.secret.code!);
    expect(sms.sent[0]!.text.length).toBeLessThanOrEqual(160);

    // The email code (the newest) still signs in.
    const verify = await call(
      "/two-factor/verify-otp",
      { code: byEmail.secret.code, trustDevice: false },
      pending,
    );
    expect(verify.status).toBe(200);
  });

  it("sends at most the hourly number of codes by SMS, then by email again", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    await db.execute(
      sql`UPDATE identity."user" SET phone_number = '+37369555124' WHERE id = ${userId}`,
    );
    const pending = await signInToCode(userId, email);
    const channels: string[] = [];
    for (let i = 0; i <= SMS_CODES_PER_HOUR; i += 1) {
      const sent = await call("/two-factor/send-otp?via=sms", {}, pending);
      channels.push(((await sent.json()) as { channel: string }).channel);
    }
    expect(channels).toEqual([...Array(SMS_CODES_PER_HOUR).fill("sms"), "email"]);
  });

  it("sends no SMS code to someone already signed in", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555125";
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    const pending = await signInToCode(userId, email);
    await call("/two-factor/send-otp", {}, pending);
    const verify = await call(
      "/two-factor/verify-otp",
      { code: (await last(email))!.secret.code, trustDevice: false },
      pending,
    );
    const session = verify.headers
      .getSetCookie()
      .map((c) => c.split(";")[0]!)
      .find((c) => c.includes("session_token="))!;
    const sent = await call("/two-factor/send-otp?via=sms", {}, session);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ channel: "email", smsBackup: false });
    expect(await last(phone)).toBeUndefined();
  });

  it("sends the invite link by SMS beside the email; the SMS link sets the password and confirms the phone", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555777";
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ru", phone },
      { box, appUrl: APP_URL },
    );
    const byEmail = (await last(email))!;
    const bySms = (await last(phone))!;
    expect(byEmail).toMatchObject({ template: "identity.set_password", channel: "email" });
    expect(bySms).toMatchObject({ template: "identity.set_password", channel: "sms" });
    const smsToken = new URL(bySms.secret.link!).searchParams.get("token")!;
    const emailToken = new URL(byEmail.secret.link!).searchParams.get("token")!;
    expect(smsToken).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(smsToken).not.toBe(emailToken);

    // The worker sends one Latin SMS segment with the short link.
    const sms = createFakeSms();
    expect(
      await deliver(
        db,
        { mailer, box, sms: sms.factory },
        { eventId: newId(), deliveryId: bySms.id, retryCount: 0, retryLimit: 5 },
      ),
    ).toBe("sent");
    expect(sms.sent[0]!.text).toContain(bySms.secret.link!);
    expect(sms.sent[0]!.text).toMatch(/^[ -~]+$/);
    expect(sms.sent[0]!.text.length).toBeLessThanOrEqual(160);

    expect(await confirmed(userId)).toBe(false);
    expect((await call("/reset-password", { token: smsToken, newPassword: PASSWORD })).status).toBe(
      200,
    );
    // The SMS reached that phone, so it is confirmed.
    expect(await confirmed(userId)).toBe(true);
    // The email link ends with it: it can no longer reset the password.
    expect(
      (await call("/reset-password", { token: emailToken, newPassword: `${PASSWORD}x` })).status,
    ).toBe(400);
  });

  it("an invite opened from the email leaves the phone unconfirmed and ends the SMS link", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555778";
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ro", phone },
      { box, appUrl: APP_URL },
    );
    const emailToken = new URL((await last(email))!.secret.link!).searchParams.get("token")!;
    const smsToken = new URL((await last(phone))!.secret.link!).searchParams.get("token")!;
    expect(
      (await call("/reset-password", { token: emailToken, newPassword: PASSWORD })).status,
    ).toBe(200);
    expect(await confirmed(userId)).toBe(false);
    expect(
      (await call("/reset-password", { token: smsToken, newPassword: `${PASSWORD}x` })).status,
    ).toBe(400);
  });

  it("a corrected number voids the old SMS link and sends fresh links", async () => {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role: "accounting", email });
    const phone = "+37369555779";
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ro", phone },
      { box, appUrl: APP_URL },
    );
    const oldToken = new URL((await last(phone))!.secret.link!).searchParams.get("token")!;
    const adminId = await createUser(db, { role: "admin" });
    await updateUser(
      db,
      auth,
      actor(adminId, ["identity.user.manage"]),
      { userId, name: "Ana Contabil", phoneNumber: "069 555 780", locale: "ro" },
      { box, appUrl: APP_URL },
    );
    // The link that went to the mistyped number no longer works.
    expect((await call("/reset-password", { token: oldToken, newPassword: PASSWORD })).status).toBe(
      400,
    );
    // Fresh links went to the email and to the corrected number.
    const fresh = (await last("+37369555780"))!;
    expect(fresh).toMatchObject({ template: "identity.set_password", channel: "sms" });
    const freshToken = new URL(fresh.secret.link!).searchParams.get("token")!;
    expect(
      (await call("/reset-password", { token: freshToken, newPassword: PASSWORD })).status,
    ).toBe(200);
    expect(await confirmed(userId)).toBe(true);
  });

  it("a plain user manager can't change the phone of someone with more access", async () => {
    const email = `${newId()}@lift.local`;
    const targetId = await createUser(db, { role: "global_admin", email });
    const managerId = await createUser(db, { role: "admin" });
    await expect(
      updateUser(
        db,
        auth,
        actor(managerId, ["identity.user.manage"]),
        { userId: targetId, name: "Max Test", phoneNumber: "069 555 781", locale: "ro" },
        { box, appUrl: APP_URL },
      ),
    ).rejects.toMatchObject({ code: "phone_locked" });
  });

  it("records a failed SMS for a retry, and never puts the code in the error", async () => {
    const { phone } = await withPhone();
    await db.transaction((tx) =>
      requestAuthSms(
        tx,
        null,
        {
          template: "identity.two_factor_code",
          recipient: phone,
          locale: "ro",
          code: "482913",
          minutes: 5,
        },
        box,
      ),
    );
    const sent = (await last(phone))!;
    const sms = createFakeSms();
    sms.fail(true);
    await expect(
      deliver(
        db,
        { mailer, box, sms: sms.factory },
        { eventId: newId(), deliveryId: sent.id, retryCount: 0, retryLimit: 5 },
      ),
    ).rejects.toThrow(/fake sms gateway down/);
    const { rows } = await db.execute<{ status: string; last_error: string }>(
      sql`SELECT status, last_error FROM notifications.delivery WHERE id = ${sent.id}`,
    );
    expect(rows[0]!.status).toBe("queued");
    expect(rows[0]!.last_error).not.toContain(sent.secret.code!);

    // A refusal a retry cannot fix (token, sender, number) fails the delivery at once.
    sms.fail("permanent");
    await expect(
      deliver(
        db,
        { mailer, box, sms: sms.factory },
        { eventId: newId(), deliveryId: sent.id, retryCount: 1, retryLimit: 5 },
      ),
    ).rejects.toThrow(/refused/);
    const after = await db.execute<{ status: string }>(
      sql`SELECT status FROM notifications.delivery WHERE id = ${sent.id}`,
    );
    expect(after.rows[0]!.status).toBe("failed");
  });
});
