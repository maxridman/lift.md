import { createHmac, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { actorForSession, telegramSignIn } from "../../src/modules/identity";
import { type Auth, createAuth } from "../../src/modules/identity/auth/config";
import { checkTelegramLaunch } from "../../src/modules/telegram";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Telegram Mini App sign-in (ADR-066): a verified launch of a linked user
 * gets a 24-hour session marked `origin = telegram`; an unlinked account, a
 * deactivated user, a 2FA role, a forged, stale or reused launch, and a
 * cross-site post get no session.
 */
const APP_URL = "http://localhost:3000";
const BOT_TOKEN = "777000:integration-test-token";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const HOUR = 3_600_000;

function signLaunch(tgUserId: number, at: Date, extra: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(at.getTime() / 1000)),
    query_id: `q${randomBytes(6).toString("hex")}`,
    user: JSON.stringify({ id: tgUserId, first_name: "Ion", language_code: "ro" }),
    ...extra,
  };
  const check = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

describeWithDb("Telegram Mini App sign-in", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let auth: Auth;
  let ipCounter = 0;
  let tgCounter = 5_000_000;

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

  async function linkedUser(
    role: "technician" | "installation" | "accounting",
    options: { deactivated?: boolean } = {},
  ) {
    const userId = await createUser(db, {
      role,
      ...(options.deactivated ? { deactivatedAt: new Date() } : {}),
    });
    tgCounter += 1;
    await db.execute(sql`INSERT INTO telegram.user_link (id, user_id, tg_user_id, tg_name)
                         VALUES (${newId()}, ${userId}, ${tgCounter}, 'Ion')`);
    return { userId, tgUserId: tgCounter };
  }

  function post(initData: string, origin = APP_URL): Promise<Response> {
    ipCounter += 1;
    return telegramSignIn(
      new Request(`${APP_URL}/api/v1/auth/telegram`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          "x-forwarded-for": `10.9.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`,
        },
        body: JSON.stringify({ initData }),
      }),
      {
        auth,
        appUrl: APP_URL,
        ipHeader: "x-forwarded-for",
        checkLaunch: (initData) =>
          checkTelegramLaunch(db, { initData, botToken: BOT_TOKEN, now: new Date() }),
      },
    );
  }

  async function audits(userId: string) {
    const { rows } = await db.execute<{ action: string; after: Record<string, unknown> }>(
      sql`SELECT action, after FROM audit.audit_log WHERE entity_id = ${userId} ORDER BY id`,
    );
    return rows;
  }

  it("signs a linked technician in for 24 hours and opens the field home", async () => {
    const { userId, tgUserId } = await linkedUser("technician");
    const res = await post(signLaunch(tgUserId, new Date()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ redirect: "/ro/m" });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("lift.session_token="));
    expect(cookie).toBeDefined();

    const { rows } = await db.execute<{ token: string; origin: string; expires_at: Date }>(
      sql`SELECT token, origin, expires_at FROM identity.session WHERE user_id = ${userId}`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.origin).toBe("telegram");
    const lifetime = new Date(rows[0]!.expires_at).getTime() - Date.now();
    expect(lifetime).toBeGreaterThan(23 * HOUR);
    expect(lifetime).toBeLessThanOrEqual(24 * HOUR);

    // The session works, and sliding keeps it at 24 hours, not the field role's 30 days.
    const later = new Date(Date.now() + HOUR);
    const actor = await actorForSession(db, {
      sessionToken: rows[0]!.token,
      requestId: newId(),
      now: later,
    });
    expect(actor?.userId).toBe(userId);
    const after = await db.execute<{ expires_at: Date }>(
      sql`SELECT expires_at FROM identity.session WHERE user_id = ${userId}`,
    );
    const slid = new Date(after.rows[0]!.expires_at).getTime() - later.getTime();
    expect(slid).toBeLessThanOrEqual(24 * HOUR);
    expect(slid).toBeGreaterThan(23 * HOUR);

    expect(await audits(userId)).toEqual([
      { action: "identity.telegram_sign_in.succeeded", after: { tgUserId } },
    ]);
  });

  it("passes a lift link on to the field home", async () => {
    const { tgUserId } = await linkedUser("installation");
    const res = await post(signLaunch(tgUserId, new Date(), { start_param: "lift_BO1042P2" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ redirect: "/ro/m?lift=BO%201042%20P%202" });
  });

  it("uses a launch only once", async () => {
    const { userId, tgUserId } = await linkedUser("technician");
    const launch = signLaunch(tgUserId, new Date());
    expect((await post(launch)).status).toBe(200);
    const again = await post(launch);
    expect(again.status).toBe(409);
    expect((await again.json()).code).toBe("telegram_launch_used");
    const { rows } = await db.execute(
      sql`SELECT 1 FROM identity.session WHERE user_id = ${userId}`,
    );
    expect(rows).toHaveLength(1);
  });

  it("refuses a 2FA role, a deactivated user and an unlinked account, with no session", async () => {
    const accountant = await linkedUser("accounting");
    const refused = await post(signLaunch(accountant.tgUserId, new Date()));
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("telegram_use_browser");
    expect(await audits(accountant.userId)).toEqual([
      {
        action: "identity.telegram_sign_in.refused",
        after: { reason: "two_factor_role", tgUserId: accountant.tgUserId },
      },
    ]);

    const gone = await linkedUser("technician", { deactivated: true });
    const inactive = await post(signLaunch(gone.tgUserId, new Date()));
    expect(inactive.status).toBe(403);
    expect((await inactive.json()).code).toBe("telegram_sign_in_refused");
    expect(await audits(gone.userId)).toEqual([
      expect.objectContaining({
        action: "identity.telegram_sign_in.refused",
        after: { reason: "inactive", tgUserId: gone.tgUserId },
      }),
    ]);

    const stranger = await post(signLaunch(999_999_001, new Date()));
    expect(stranger.status).toBe(403);
    expect((await stranger.json()).code).toBe("telegram_not_linked");

    const { rows } = await db.execute(
      sql`SELECT 1 FROM identity.session
           WHERE user_id IN (${accountant.userId}, ${gone.userId})`,
    );
    expect(rows).toHaveLength(0);
  });

  it("refuses forged, stale and cross-site launches", async () => {
    const { tgUserId } = await linkedUser("technician");
    const forged = signLaunch(tgUserId, new Date()).replace("Ion", "Eve");
    expect((await (await post(forged)).json()).code).toBe("telegram_launch_invalid");

    const stale = await post(signLaunch(tgUserId, new Date(Date.now() - 10 * 60_000)));
    expect(stale.status).toBe(401);
    expect((await stale.json()).code).toBe("telegram_launch_stale");

    const crossSite = await post(signLaunch(tgUserId, new Date()), "https://evil.example");
    expect(crossSite.status).toBe(403);

    const malformed = await post("");
    expect(malformed.status).toBe(422);
  });

  it("does not expose the session endpoint over HTTP", async () => {
    const { userId, tgUserId } = await linkedUser("technician");
    for (const path of ["/telegram-session", "/telegramSession", "/telegram/session"]) {
      const res = await auth.handler(
        new Request(`${APP_URL}/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: APP_URL },
          body: JSON.stringify({ userId, tgUserId }),
        }),
      );
      expect(res.status).toBe(404);
    }
    const { rows } = await db.execute(
      sql`SELECT 1 FROM identity.session WHERE user_id = ${userId}`,
    );
    expect(rows).toHaveLength(0);
  });

  it("does not exist without a bot token", async () => {
    const res = await telegramSignIn(
      new Request(`${APP_URL}/api/v1/auth/telegram`, { method: "POST", body: "{}" }),
      { auth, appUrl: APP_URL, ipHeader: "x-forwarded-for", checkLaunch: undefined },
    );
    expect(res.status).toBe(404);
  });
});
