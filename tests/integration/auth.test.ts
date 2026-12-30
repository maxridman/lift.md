import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { actorForSession } from "../../src/modules/identity";
import { type Auth, createAuth } from "../../src/modules/identity/auth/config";
import { issueSetPasswordLink } from "../../src/modules/identity/auth/set-password";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 5 (plan row 5): Better Auth against our identity tables, through
 * its HTTP handler as the browser reaches it. Sign-up and impersonation are
 * absent, the 31st sign-in from one address gets 429, a deactivated user can't sign in,
 * sessions get the role's lifetime and idle limit.
 */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const PASSWORD = "Correct horse battery 7";

describeWithDb("auth flows", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let auth: Auth;
  let ipCounter = 0;
  let ip = "";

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

  // A fresh client IP per test, so one test's rate-limit window doesn't leak into another.
  beforeEach(() => {
    ipCounter += 1;
    ip = `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
  });

  function call(
    path: string,
    body?: unknown,
    cookie?: string,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    return auth.handler(
      new Request(`${APP_URL}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: APP_URL,
          "x-forwarded-for": ip,
          ...(cookie ? { cookie } : {}),
          ...extra,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  /** The token from the newest delivery's sealed link, as the worker would open it. */
  async function lastLinkToken(): Promise<string> {
    const { rows } = await db.execute<{
      id: string;
      secret_ciphertext: Buffer;
      secret_nonce: Buffer;
      secret_key_version: number;
    }>(sql`SELECT id, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery ORDER BY created_at DESC, id DESC LIMIT 1`);
    const row = rows[0]!;
    const { link } = JSON.parse(
      box.open(
        {
          ciphertext: row.secret_ciphertext,
          nonce: row.secret_nonce,
          keyVersion: row.secret_key_version,
        },
        `delivery:${row.id}`,
      ),
    ) as { link: string };
    return new URL(link).searchParams.get("token")!;
  }

  async function invite(options: Parameters<typeof createUser>[1] = {}) {
    const email = options.email ?? `${newId()}@lift.local`;
    const userId = await createUser(db, { ...options, email });
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ro" },
      { box, appUrl: APP_URL },
    );
    return { userId, email, token: await lastLinkToken() };
  }

  async function onboard(options: Parameters<typeof createUser>[1] = {}) {
    const invited = await invite(options);
    const reset = await call("/reset-password", { token: invited.token, newPassword: PASSWORD });
    expect(reset.status).toBe(200);
    return invited;
  }

  /** The code from the newest delivery, as the worker would open it. */
  async function lastCode(): Promise<string> {
    const { rows } = await db.execute<{
      id: string;
      secret_ciphertext: Buffer;
      secret_nonce: Buffer;
      secret_key_version: number;
    }>(sql`SELECT id, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery WHERE template = 'identity.two_factor_code'
            ORDER BY created_at DESC, id DESC LIMIT 1`);
    const row = rows[0]!;
    return (
      JSON.parse(
        box.open(
          {
            ciphertext: row.secret_ciphertext,
            nonce: row.secret_nonce,
            keyVersion: row.secret_key_version,
          },
          `delivery:${row.id}`,
        ),
      ) as { code: string }
    ).code;
  }

  /**
   * Signs in as a user does: the password, then the emailed code when the
   * role requires 2FA (ADR-068; tests/integration/two-factor.test.ts covers
   * the code step itself). Returns the response that carries the session.
   */
  async function signIn(email: string): Promise<Response> {
    const first = await call("/sign-in/email", { email, password: PASSWORD });
    if (first.status !== 200) return first;
    const body = (await first.clone().json()) as { twoFactorRedirect?: boolean };
    if (!body.twoFactorRedirect) return first;
    const pending = first.headers
      .getSetCookie()
      .find((c) => c.startsWith("lift.two_factor="))!
      .split(";")[0]!;
    expect((await call("/two-factor/send-otp", {}, pending)).status).toBe(200);
    return call("/two-factor/verify-otp", { code: await lastCode() }, pending);
  }

  function sessionCookie(response: Response): string {
    const cookies = response.headers.getSetCookie();
    const found = cookies.find((c) => c.startsWith("lift.session_token="));
    if (!found) throw new Error(`no session cookie (status ${response.status})`);
    return found.split(";")[0]!;
  }

  async function count(query: ReturnType<typeof sql>): Promise<number> {
    const { rows } = await db.execute<{ n: string }>(query);
    return Number(rows[0]?.n);
  }

  /** A browser with pushes on, tied to the newest session (or to none). */
  async function addPushDevice(userId: string, onSession: boolean): Promise<void> {
    await db.execute(sql`
      INSERT INTO notifications.push_subscription
        (id, user_id, session_id, endpoint, p256dh, auth, locale, created_at, last_seen_at)
      VALUES (${newId()}, ${userId},
              ${onSession ? sql`(SELECT id FROM identity.session WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC LIMIT 1)` : null},
              ${`https://fcm.googleapis.com/fcm/send/${newId()}`}, ${"B".repeat(87)}, ${"a".repeat(22)},
              'ro', now(), now())`);
  }
  const pushDevices = (userId: string) =>
    count(sql`SELECT count(*) AS n FROM notifications.push_subscription WHERE user_id = ${userId}`);

  it("signing out ends the pushes of that browser only (ADR-119)", async () => {
    const { userId, email } = await onboard({ role: "accounting" });
    const cookie = sessionCookie(await signIn(email));
    await addPushDevice(userId, true);
    await addPushDevice(userId, false);
    // A forged cookie signs nobody out and removes nothing.
    await call("/sign-out", {}, "lift.session_token=forged.signature");
    expect(await pushDevices(userId)).toBe(2);
    expect((await call("/sign-out", {}, cookie)).status).toBe(200);
    expect(await pushDevices(userId)).toBe(1);
  });

  it("a password reset ends the pushes on every device (ADR-119)", async () => {
    const { userId, email } = await onboard({ role: "accounting" });
    await addPushDevice(userId, false);
    expect((await call("/request-password-reset", { email })).status).toBe(200);
    const token = await lastLinkToken();
    const reset = await call("/reset-password", { token, newPassword: `${PASSWORD}8` });
    expect(reset.status).toBe(200);
    expect(await pushDevices(userId)).toBe(0);
  });

  it("refuses sign-up and has no impersonation or SMS route", async () => {
    const signUp = await call("/sign-up/email", {
      email: "x@lift.local",
      password: PASSWORD,
      name: "X",
    });
    expect(signUp.status).toBe(404);
    expect((await call("/admin/impersonate-user", { userId: newId() })).status).toBe(404);
    expect((await call("/phone-number/send-otp", { phoneNumber: "+37369000000" })).status).toBe(
      404,
    );
  });

  it("sets a password from the emailed link, signs in, and gets an actor", async () => {
    const { userId, email, token } = await onboard({ role: "accounting" });
    const signedIn = await signIn(email);
    expect(signedIn.status).toBe(200);
    const cookie = sessionCookie(signedIn);

    const session = (await (await call("/get-session", undefined, cookie)).json()) as {
      session: { token: string };
    };
    const actor = await actorForSession(db, {
      sessionToken: session.session.token,
      requestId: newId(),
      now: new Date(),
    });
    expect(actor?.userId).toBe(userId);
    expect(actor?.permissions.has("billing.read")).toBe(true);

    // The link works once, and setting the password is audited.
    expect((await call("/reset-password", { token, newPassword: PASSWORD })).status).toBe(400);
    expect(
      await count(
        sql`SELECT count(*) AS n FROM audit.audit_log
              WHERE entity_id = ${userId} AND action = 'identity.password.set'`,
      ),
    ).toBe(1);
  });

  it("stores the set-password token hashed, never as issued", async () => {
    const { token } = await invite();
    expect(
      await count(
        sql`SELECT count(*) AS n FROM identity.verification WHERE identifier LIKE ${"%" + token + "%"}`,
      ),
    ).toBe(0);
  });

  it("refuses a password that breaks the policy (ADR-041)", async () => {
    const { token } = await invite();
    for (const newPassword of [
      "Short1a",
      "no capital 1",
      "NO LOWER 1",
      "No digit here",
      "Parolă 12",
    ]) {
      expect((await call("/reset-password", { token, newPassword })).status).toBe(400);
    }
    expect((await call("/reset-password", { token, newPassword: "Abcdefg1" })).status).toBe(200);
  });

  it("signs in with a phone number and password", async () => {
    const phone = `+3736${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
    const { userId } = await onboard({ role: "technician" });
    await db.execute(sql`UPDATE identity."user" SET phone_number = ${phone} WHERE id = ${userId}`);
    const signIn = await call("/sign-in/phone-number", { phoneNumber: phone, password: PASSWORD });
    expect(signIn.status).toBe(200);
  });

  it("gives a technician a 30-day session and an admin a 7-day one", async () => {
    const tech = await onboard({ role: "technician" });
    const admin = await onboard({ role: "admin" });
    for (const [who, days] of [
      [tech, 30],
      [admin, 7],
    ] as const) {
      expect((await signIn(who.email)).status).toBe(200);
      const { rows } = await db.execute<{ days: number }>(
        sql`SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days
              FROM identity.session WHERE user_id = ${who.userId}`,
      );
      expect(rows[0]?.days).toBe(days);
    }
  });

  it("remembers an office device for 30 days when asked, never a 2FA role's (Max 2026-12-19)", async () => {
    const remember = { "x-lift-remember-device": "1" };
    async function session(userId: string) {
      const { rows } = await db.execute<{ days: number; remember: boolean }>(
        sql`SELECT round(extract(epoch FROM expires_at - now()) / 86400)::int AS days, remember
              FROM identity.session WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 1`,
      );
      return rows[0];
    }
    const plain = await onboard({ role: "sales" });
    expect((await call("/sign-in/email", { email: plain.email, password: PASSWORD })).status).toBe(
      200,
    );
    expect(await session(plain.userId)).toEqual({ days: 7, remember: false });
    expect(
      (await call("/sign-in/email", { email: plain.email, password: PASSWORD })).headers
        .getSetCookie()
        .filter((c) => c.startsWith("lift.session_token="))
        .at(-1),
    ).toMatch(/Max-Age=604800/);

    const ticked = await onboard({ role: "sales" });
    const response = await call(
      "/sign-in/email",
      { email: ticked.email, password: PASSWORD },
      undefined,
      remember,
    );
    expect(response.status).toBe(200);
    expect(await session(ticked.userId)).toEqual({ days: 30, remember: true });
    // The cookie lives as long as the longest session; the row decides.
    // The browser keeps the cookie as long as the session (the last Set-Cookie wins).
    const setCookie = response.headers
      .getSetCookie()
      .filter((c) => c.startsWith("lift.session_token="))
      .at(-1);
    expect(Number(/Max-Age=(\d+)/.exec(setCookie ?? "")?.[1])).toBeGreaterThan(29 * 86400);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//);
    // The session slides by 30 days, not 7.
    await db.execute(
      sql`UPDATE identity.session SET updated_at = now() - interval '1 hour', expires_at = now() + interval '1 day'
           WHERE user_id = ${ticked.userId}`,
    );
    const { session: live } = (await (
      await call("/get-session", undefined, sessionCookie(response))
    ).json()) as { session: { token: string } };
    expect(
      await actorForSession(db, { sessionToken: live.token, requestId: newId(), now: new Date() }),
    ).not.toBeNull();
    expect((await session(ticked.userId))?.days).toBe(30);

    // A role with money or user rights keeps its 7 days and 12 h idle limit.
    const admin = await onboard({ role: "admin" });
    const first = await call(
      "/sign-in/email",
      { email: admin.email, password: PASSWORD },
      undefined,
      remember,
    );
    const pending = first.headers
      .getSetCookie()
      .find((c) => c.startsWith("lift.two_factor="))!
      .split(";")[0]!;
    expect((await call("/two-factor/send-otp", {}, pending)).status).toBe(200);
    const verified = await call(
      "/two-factor/verify-otp",
      { code: await lastCode() },
      pending,
      remember,
    );
    expect(verified.status).toBe(200);
    expect(await session(admin.userId)).toEqual({ days: 7, remember: false });
  });

  it("answers the 31st sign-in from one address in 15 minutes with 429", async () => {
    // Loose per address (the office shares one); each account has its own tighter limit below.
    const { email } = await onboard();
    for (let attempt = 1; attempt <= 30; attempt += 1) {
      const other = `nobody-${attempt}-${email}`;
      expect(
        (await call("/sign-in/email", { email: other, password: "wrong password!!" })).status,
      ).toBe(401);
    }
    expect((await call("/sign-in/email", { email, password: PASSWORD })).status).toBe(429);
  });

  it("limits sign-in per account even when every attempt claims a new IP", async () => {
    const { email } = await onboard();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      ip = `192.0.2.${attempt}`; // A spoofed X-Forwarded-For per attempt.
      expect((await call("/sign-in/email", { email, password: "wrong password!!" })).status).toBe(
        401,
      );
    }
    ip = "192.0.2.200";
    // Case and spaces don't make a new account key.
    expect(
      (await call("/sign-in/email", { email: ` ${email.toUpperCase()}`, password: PASSWORD }))
        .status,
    ).toBe(429);
    // The key is a hash: no address is stored in the limiter table.
    expect(
      await count(
        sql`SELECT count(*) AS n FROM identity.rate_limit WHERE key LIKE ${"%" + email + "%"}`,
      ),
    ).toBe(0);
  });

  it("refuses a set-password link once its user is deactivated, and burns it", async () => {
    const { userId, token } = await invite();
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${userId}`);
    expect((await call("/reset-password", { token, newPassword: PASSWORD })).status).toBe(400);
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = NULL WHERE id = ${userId}`);
    expect((await call("/reset-password", { token, newPassword: PASSWORD })).status).toBe(400);
    expect(
      await count(sql`SELECT count(*) AS n FROM identity.account WHERE user_id = ${userId}`),
    ).toBe(0);
  });

  it("gives a deactivated user no actor and no new session", async () => {
    const { userId, email } = await onboard();
    const cookie = sessionCookie(await signIn(email));
    const before = (await (await call("/get-session", undefined, cookie)).json()) as {
      session: { token: string };
    };
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${userId}`);
    expect(
      await actorForSession(db, {
        sessionToken: before.session.token,
        requestId: newId(),
        now: new Date(),
      }),
    ).toBeNull();
    const again = await call("/sign-in/email", { email, password: PASSWORD });
    expect(again.status).not.toBe(200);
    expect(
      await count(sql`SELECT count(*) AS n FROM identity.session WHERE user_id = ${userId}`),
    ).toBe(1);
  });

  it("ends an admin session idle for 12 hours and slides an active one", async () => {
    const { email, userId } = await onboard({ role: "admin" });
    expect((await signIn(email)).status).toBe(200);
    const { rows } = await db.execute<{ token: string }>(
      sql`SELECT token FROM identity.session WHERE user_id = ${userId}`,
    );
    const sessionToken = rows[0]!.token;
    const later = (hours: number) => new Date(Date.now() + hours * 3_600_000);

    // A request after 2 h slides the session.
    expect(
      await actorForSession(db, { sessionToken, requestId: newId(), now: later(2) }),
    ).not.toBeNull();
    // 12 h after that request: idle, and the session is gone.
    expect(
      await actorForSession(db, { sessionToken, requestId: newId(), now: later(14) }),
    ).toBeNull();
    expect(
      await count(sql`SELECT count(*) AS n FROM identity.session WHERE user_id = ${userId}`),
    ).toBe(0);
  });

  it("queues a reset email for a known address and nothing for an unknown one", async () => {
    const { email } = await onboard();
    const resets = () =>
      count(
        sql`SELECT count(*) AS n FROM notifications.delivery WHERE template = 'identity.reset_password'`,
      );
    const before = await resets();
    expect((await call("/request-password-reset", { email: "nobody@lift.local" })).status).toBe(
      200,
    );
    expect(await resets()).toBe(before);
    expect((await call("/request-password-reset", { email })).status).toBe(200);
    expect(await resets()).toBe(before + 1);
  });
});
