import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { forgetTrustedDevices } from "../../src/modules/identity";
import { type Auth, createAuth } from "../../src/modules/identity/auth/config";
import { issueSetPasswordLink } from "../../src/modules/identity/auth/set-password";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Phase 5 (ADR-067): 2FA by a code sent to the work email. Global Admin,
 * Admin, Accounting and Management get no session from a password alone; the
 * code arrives sealed through the outbox, works once, expires, stops after 5
 * wrong tries; a trusted device skips the code for 30 days until an admin
 * makes the user's devices forget it. Other roles sign in as before.
 */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const PASSWORD = "Correct horse battery 7";

describeWithDb("two-factor sign-in by email code", () => {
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

  beforeEach(() => {
    ipCounter += 1;
    ip = `10.1.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
  });

  function call(path: string, body?: unknown, cookie?: string): Promise<Response> {
    return auth.handler(
      new Request(`${APP_URL}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          origin: APP_URL,
          "x-forwarded-for": ip,
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  /** The newest sealed delivery to `email`, opened as the worker would. */
  async function lastSecret(email: string): Promise<{ template: string; secret: unknown }> {
    const { rows } = await db.execute<{
      id: string;
      template: string;
      secret_ciphertext: Buffer;
      secret_nonce: Buffer;
      secret_key_version: number;
    }>(sql`SELECT id, template, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery WHERE recipient = ${email}
            ORDER BY created_at DESC, id DESC LIMIT 1`);
    const row = rows[0]!;
    const secret: unknown = JSON.parse(
      box.open(
        {
          ciphertext: row.secret_ciphertext,
          nonce: row.secret_nonce,
          keyVersion: row.secret_key_version,
        },
        `delivery:${row.id}`,
      ),
    );
    return { template: row.template, secret };
  }

  async function onboard(role: "accounting" | "admin" | "technician") {
    const email = `${newId()}@lift.local`;
    const userId = await createUser(db, { role, email });
    await issueSetPasswordLink(
      auth,
      db,
      null,
      { userId, email, locale: "ro" },
      { box, appUrl: APP_URL },
    );
    const { secret } = await lastSecret(email);
    const token = new URL((secret as { link: string }).link).searchParams.get("token")!;
    expect((await call("/reset-password", { token, newPassword: PASSWORD })).status).toBe(200);
    return { userId, email };
  }

  function cookie(response: Response, name: string): string | undefined {
    return response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0]!)
      .find((c) => c.startsWith(`lift.${name}=`) && !c.endsWith("="));
  }

  async function sessions(userId: string): Promise<number> {
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM identity.session WHERE user_id = ${userId}`,
    );
    return Number(rows[0]?.n);
  }

  /** Password step, then asks for the code; returns the pending 2FA cookie and the code. */
  async function challenge(email: string, trustCookie?: string) {
    const signIn = await call("/sign-in/email", { email, password: PASSWORD }, trustCookie);
    expect(signIn.status).toBe(200);
    expect(((await signIn.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(true);
    expect(cookie(signIn, "session_token")).toBeUndefined();
    const pending = cookie(signIn, "two_factor")!;
    expect(pending).toBeDefined();
    expect((await call("/two-factor/send-otp", {}, pending)).status).toBe(200);
    const { template, secret } = await lastSecret(email);
    expect(template).toBe("identity.two_factor_code");
    return { pending, secret: secret as { code: string; minutes: number } };
  }

  function admin(userId: string, permissions: PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  it("requires 2FA for the four office roles, and a user's flag follows the role", async () => {
    const { rows } = await db.execute<{ code: string }>(
      sql`SELECT code FROM identity.role WHERE requires_2fa ORDER BY code`,
    );
    expect(rows.map((r) => r.code)).toEqual(["accounting", "admin", "global_admin", "management"]);

    const userId = await createUser(db, { role: "technician" });
    const flag = async () =>
      (
        await db.execute<{ on: boolean }>(
          sql`SELECT two_factor_enabled AS on FROM identity."user" WHERE id = ${userId}`,
        )
      ).rows[0]?.on;
    expect(await flag()).toBe(false);
    await db.execute(sql`UPDATE identity."user" SET role_code = 'accounting' WHERE id = ${userId}`);
    expect(await flag()).toBe(true);
    // Nobody switches it off directly: the trigger puts it back.
    await db.execute(
      sql`UPDATE identity."user" SET two_factor_enabled = false WHERE id = ${userId}`,
    );
    expect(await flag()).toBe(true);
  });

  it("gives an accountant no session from the password alone, then one after the emailed code", async () => {
    const { userId, email } = await onboard("accounting");
    const { pending, secret } = await challenge(email);
    expect(secret.code).toMatch(/^[0-9]{6}$/);
    expect(secret.minutes).toBe(5);
    expect(await sessions(userId)).toBe(0);

    const verified = await call("/two-factor/verify-otp", { code: secret.code }, pending);
    expect(verified.status).toBe(200);
    expect(cookie(verified, "session_token")).toBeDefined();
    expect(await sessions(userId)).toBe(1);

    const { rows } = await db.execute<{ action: string }>(
      sql`SELECT action FROM audit.audit_log WHERE entity_id = ${userId}
            AND action LIKE 'identity.two_factor.%' ORDER BY occurred_at, id`,
    );
    expect(rows.map((r) => r.action)).toEqual([
      "identity.two_factor.code_sent",
      "identity.two_factor.passed",
    ]);
    // The code and the pending sign-in work once.
    expect((await call("/two-factor/verify-otp", { code: secret.code }, pending)).status).not.toBe(
      200,
    );
  });

  it("refuses a wrong code, and the right one after 5 wrong tries", async () => {
    const { userId, email } = await onboard("admin");
    const { pending, secret } = await challenge(email);
    const wrong = secret.code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) {
      expect((await call("/two-factor/verify-otp", { code: wrong }, pending)).status).toBe(401);
    }
    expect((await call("/two-factor/verify-otp", { code: secret.code }, pending)).status).toBe(400);
    expect(await sessions(userId)).toBe(0);
  });

  it("refuses a code after its 5 minutes", async () => {
    const { userId, email } = await onboard("accounting");
    const { pending, secret } = await challenge(email);
    // Code rows hold "<hash>:<attempts>"; trust and pending sign-in rows hold a user id.
    await db.execute(
      sql`UPDATE identity.verification SET expires_at = now() - interval '1 second'
           WHERE value LIKE '%:%'`,
    );
    expect((await call("/two-factor/verify-otp", { code: secret.code }, pending)).status).toBe(400);
    expect(await sessions(userId)).toBe(0);
  });

  it("skips the code on a trusted device until an admin makes the devices forget it", async () => {
    const { userId, email } = await onboard("accounting");
    const { pending, secret } = await challenge(email);
    const verified = await call(
      "/two-factor/verify-otp",
      { code: secret.code, trustDevice: true },
      pending,
    );
    expect(verified.status).toBe(200);
    const trust = cookie(verified, "trust_device")!;
    expect(trust).toBeDefined();

    const again = await call("/sign-in/email", { email, password: PASSWORD }, trust);
    expect(again.status).toBe(200);
    expect(cookie(again, "session_token")).toBeDefined();
    const renewed = cookie(again, "trust_device")!;
    expect(renewed).toBeDefined();

    const adminId = await createUser(db, { role: "admin" });
    await forgetTrustedDevices(db, admin(adminId, ["identity.user.manage"]), {
      userId,
      reason: "Laptop lost",
    });
    expect(await sessions(userId)).toBe(0);

    const afterReset = await call("/sign-in/email", { email, password: PASSWORD }, renewed);
    expect(((await afterReset.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(
      true,
    );
    const { rows } = await db.execute<{ reason: string }>(
      sql`SELECT reason FROM audit.audit_log WHERE entity_id = ${userId}
            AND action = 'identity.two_factor.devices_forgotten'`,
    );
    expect(rows[0]?.reason).toBe("Laptop lost");
  });

  it("needs identity.user.manage and a reason to make a user's devices forget them", async () => {
    const { userId } = await onboard("accounting");
    const someone = await createUser(db, { role: "technician" });
    await expect(
      forgetTrustedDevices(db, admin(someone, []), { userId, reason: "Laptop lost" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      forgetTrustedDevices(db, admin(someone, ["identity.user.manage"]), { userId, reason: " " }),
    ).rejects.toThrow();
  });

  it("signs a technician in with the password alone", async () => {
    const { email } = await onboard("technician");
    const signIn = await call("/sign-in/email", { email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(cookie(signIn, "session_token")).toBeDefined();
  });

  it("keeps the routes that would switch 2FA off or go around it closed", async () => {
    for (const path of [
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/two-factor/verify-totp",
      "/two-factor/generate-backup-codes",
      "/two-factor/verify-backup-code",
    ]) {
      expect((await call(path, {})).status, path).toBe(404);
    }
  });
});
