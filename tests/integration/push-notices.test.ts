import { createECDH, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakePush } from "../../src/integrations/webpush/fake";
import { deactivateUser, endUserSession, forgetTrustedDevices } from "../../src/modules/identity";
import {
  getMyNoticeSettings,
  listMyPushDevices,
  notifyUsers,
  openMyNotice,
  removePushDevice,
  requestPush,
  saveMyNoticeSettings,
  savePushDevice,
  sendPush,
  sendTestPush,
  sweepPush,
  syncPushDevice,
} from "../../src/modules/notifications";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { addOverride, createSession, createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Push notifications (ADR-119): a bell notice on the person's own devices,
 * under their settings, quiet hours and burst limit, and the devices
 * themselves: turned on, moved, ended with the session.
 */
const APP = "https://crm.example";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
// Chisinau is UTC+2 in December: 12:00 and 22:00 local.
const NOON = new Date("2026-12-21T10:00:00Z");
const NIGHT = new Date("2026-12-21T20:00:00Z");
const MORNING = new Date("2026-12-22T06:00:00Z");
const minutes = (from: Date, m: number) => new Date(from.getTime() + m * 60_000);

describeWithDb("push notifications (ADR-119)", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const fake = createFakePush();

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
    userAgent: WINDOWS,
  });

  async function person() {
    const userId = await createUser(db, { role: "procurement" });
    return {
      userId,
      self: actor(userId, "procurement", [
        "identity.self.manage",
        "procurement.manage",
        "procurement.read",
      ]),
    };
  }
  type Person = Awaited<ReturnType<typeof person>>;

  const browser = (locale: "ro" | "ru" | "en" = "ru") => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${newId()}`,
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
    locale,
  });

  async function turnOn(p: Person, locale: "ro" | "ru" | "en" = "ru", at = NOON) {
    const b = browser(locale);
    const { deviceId } = await savePushDevice(db, p.self, b, { now: () => at });
    return { ...b, deviceId };
  }

  const notify = (userId: string, n = 1) =>
    db.transaction((tx) =>
      notifyUsers(tx, admin, {
        template: "procurement.request.created",
        userIds: [userId],
        data: { requestId: newId(), number: `CA-${1000 + n}` },
      }),
    );

  async function events(type: string, userId: string) {
    const { rows } = await db.execute<{ event_id: string; payload: Record<string, unknown> }>(sql`
      SELECT o.event_id, o.payload FROM platform.outbox o
       WHERE o.event_type = ${type}
         AND (o.payload->>'userId' = ${userId}
           OR o.payload->>'deviceId' IN
              (SELECT id::text FROM notifications.push_subscription WHERE user_id = ${userId}))
       ORDER BY o.id`);
    return rows.map((r) => ({ eventId: r.event_id, payload: r.payload }));
  }
  const noticeEvents = (userId: string) => events("notifications.notice.created.v1", userId);
  const pushEvents = (userId: string) => events("notifications.push.requested.v1", userId);

  /** Runs the deciding subscriber on the person's newest notice. */
  async function decide(p: Person, now = NOON) {
    return requestPush(db, { now: () => now }, (await noticeEvents(p.userId)).at(-1));
  }
  const sendOne = (event: unknown, now = NOON) =>
    sendPush(db, { gateway: fake, appUrl: APP, now: () => now }, event);
  async function sendAll(p: Person, now = NOON) {
    const outcomes: string[] = [];
    for (const e of await pushEvents(p.userId)) outcomes.push((await sendOne(e, now)).outcome);
    return outcomes;
  }
  const sentTo = (endpoint: string) =>
    fake.sent.filter((s) => s.endpoint === endpoint).map((s) => s.message.notification);

  async function change(
    p: Person,
    patch: Partial<Awaited<ReturnType<typeof getMyNoticeSettings>>>,
  ) {
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, { ...settings, ...patch });
  }
  const states = async (userId: string) =>
    (
      await db.execute<{ state: string }>(
        sql`SELECT state FROM notifications.push_notice WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows.map((r) => r.state);
  async function sessionOf(p: Person): Promise<string> {
    const token = await createSession(db, p.userId, new Date(Date.now() + 3_600_000));
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM identity.session WHERE token = ${token}`,
    );
    return rows[0]!.id;
  }
  const deviceIds = async (p: Person) => (await listMyPushDevices(db, p.self)).map((d) => d.id);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    // Someone must stay able to manage users, or nobody can be deactivated.
    await addOverride(db, {
      userId: admin.userId,
      permission: "identity.user.manage",
      effect: "grant",
      createdBy: admin.userId,
    });
    await db.execute(sql`
      INSERT INTO identity.account (id, account_id, provider_id, user_id, created_at, updated_at)
      VALUES (${newId()}, ${admin.userId}, 'credential', ${admin.userId}, now(), now())`);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  describe("a notice", () => {
    it("queues one push per device, once, in each device's language", async () => {
      const p = await person();
      const desk = await turnOn(p, "ru");
      const phone = await turnOn(p, "en");
      await notify(p.userId);
      expect(await decide(p)).toBe("sent");
      expect(await decide(p)).toBe("duplicate");
      expect(await pushEvents(p.userId)).toHaveLength(2);
      expect(await sendAll(p)).toEqual(["sent", "sent"]);
      expect(await sendAll(p)).toEqual(["duplicate", "duplicate"]);

      const [ru] = sentTo(desk.endpoint);
      const [en] = sentTo(phone.endpoint);
      expect(ru!.body ?? ru!.title).toContain("CA-1001");
      expect(ru!.title).not.toBe(en!.title);
      const { rows } = await db.execute<{ id: string }>(
        sql`SELECT id FROM notifications.notification WHERE user_id = ${p.userId}`,
      );
      expect(ru).toMatchObject({
        navigate: `${APP}/ru/notifications/open/${rows[0]!.id}`,
        app_badge: "1",
        silent: false,
      });
      expect(en!.navigate).toBe(`${APP}/en/notifications/open/${rows[0]!.id}`);
    });

    it("puts only row ids in the event, never the device's address", async () => {
      const p = await person();
      await turnOn(p);
      await notify(p.userId);
      await decide(p);
      const [event] = await pushEvents(p.userId);
      expect(Object.keys(event!.payload).sort()).toEqual([
        "deviceId",
        "kind",
        "noticeId",
        "silent",
      ]);
    });

    it("links straight to the page when the bell is off for the kind", async () => {
      const p = await person();
      const d = await turnOn(p, "ro");
      const { categories } = await getMyNoticeSettings(db, p.self);
      await change(p, { categories: categories.map((c) => ({ ...c, bell: false })) });
      await notify(p.userId);
      await decide(p);
      await sendAll(p);
      expect(sentTo(d.endpoint)[0]!.navigate).toMatch(
        /^https:\/\/crm\.example\/ro\/procurement\/[^/]*/,
      );
    });

    it("is not pushed without a device, or when the kind is off in Push", async () => {
      const none = await person();
      await notify(none.userId);
      expect(await decide(none)).toBe("no_device");

      const off = await person();
      await turnOn(off);
      const { categories } = await getMyNoticeSettings(db, off.self);
      await change(off, { categories: categories.map((c) => ({ ...c, push: false })) });
      await notify(off.userId);
      expect(await decide(off)).toBe("switched_off");
    });

    it("is not pushed to someone deactivated or without the right (RBAC)", async () => {
      const gone = await person();
      await turnOn(gone);
      await notify(gone.userId);
      await db.execute(
        sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone.userId}`,
      );
      expect(await decide(gone)).toBe("no_access");

      const revoked = await person();
      await turnOn(revoked);
      await notify(revoked.userId);
      await addOverride(db, {
        userId: revoked.userId,
        permission: "procurement.manage",
        effect: "revoke",
        createdBy: admin.userId,
      });
      expect(await decide(revoked)).toBe("no_access");
    });

    it("checks the right again on send, and the device's owner", async () => {
      const p = await person();
      const d = await turnOn(p);
      await notify(p.userId);
      await decide(p);
      const [event] = await pushEvents(p.userId);
      await addOverride(db, {
        userId: p.userId,
        permission: "procurement.manage",
        effect: "revoke",
        createdBy: admin.userId,
      });
      expect(await sendOne(event)).toEqual({ outcome: "no_access" });

      const q = await person();
      const shared = await turnOn(q);
      await notify(q.userId);
      await decide(q);
      const [queued] = await pushEvents(q.userId);
      const next = await person();
      await db.execute(
        sql`UPDATE notifications.push_subscription SET user_id = ${next.userId} WHERE id = ${shared.deviceId}`,
      );
      expect(await sendOne(queued)).toEqual({ outcome: "no_access" });
      expect(sentTo(d.endpoint)).toHaveLength(0);
      expect(sentTo(shared.endpoint)).toHaveLength(0);
    });

    it("ignores a malformed job", async () => {
      expect(await requestPush(db, {}, { eventId: "x" })).toBe("invalid");
      const unknown = {
        eventId: newId(),
        payload: { userId: newId(), template: "no.such", data: {}, notificationId: null },
      };
      expect(await requestPush(db, {}, unknown)).toBe("invalid");
      expect(await sendOne({})).toEqual({ outcome: "invalid" });
    });
  });

  describe("quiet hours and the burst limit", () => {
    it("goes without sound at night by default", async () => {
      const p = await person();
      const d = await turnOn(p);
      await notify(p.userId);
      expect(await decide(p, NIGHT)).toBe("sent");
      await sendAll(p, NIGHT);
      expect(sentTo(d.endpoint)[0]!.silent).toBe(true);
      expect(fake.sent.at(-1)!.urgency).toBe("normal");
    });

    it("waits for the morning when the person holds notices", async () => {
      const p = await person();
      await turnOn(p);
      await change(p, { quietMode: "hold" });
      await notify(p.userId);
      expect(await decide(p, NIGHT)).toBe("held");
      await sweepPush(db, { now: () => minutes(NIGHT, 60) });
      expect(await states(p.userId)).toEqual(["held"]);
      await sweepPush(db, { now: () => MORNING });
      expect(await states(p.userId)).toEqual(["sent"]);
      expect(await sendAll(p, MORNING)).toEqual(["sent"]);
    });

    it("drops a held notice when the right, the switch or the device is gone by then", async () => {
      const revoked = await person();
      const off = await person();
      const signedOut = await person();
      for (const p of [revoked, off, signedOut]) {
        await turnOn(p);
        await change(p, { quietMode: "hold" });
        await notify(p.userId);
        expect(await decide(p, NIGHT)).toBe("held");
      }
      await addOverride(db, {
        userId: revoked.userId,
        permission: "procurement.manage",
        effect: "revoke",
        createdBy: admin.userId,
      });
      const { categories } = await getMyNoticeSettings(db, off.self);
      await change(off, { categories: categories.map((c) => ({ ...c, push: false })) });
      await removePushDevice(db, signedOut.self, { deviceId: (await deviceIds(signedOut))[0]! });
      await sweepPush(db, { now: () => MORNING });
      for (const p of [revoked, off, signedOut]) {
        expect(await states(p.userId)).toEqual(["dropped"]);
      }
    });

    it.each([3, 5, 10, null] as const)(
      "keeps to a limit of %s in ten minutes",
      async (burstLimit) => {
        const p = await person();
        await turnOn(p);
        await change(p, { burstLimit });
        const outcomes = [];
        for (let i = 0; i < 11; i += 1) {
          await notify(p.userId, i);
          outcomes.push(await decide(p));
        }
        expect(outcomes.filter((o) => o === "sent")).toHaveLength(burstLimit ?? 11);
        expect(outcomes.filter((o) => o === "folded")).toHaveLength(11 - (burstLimit ?? 11));
      },
    );

    it("says how many more there were, once, after the burst", async () => {
      const p = await person();
      const d = await turnOn(p, "en");
      await change(p, { burstLimit: 3 });
      for (let i = 0; i < 5; i += 1) {
        await notify(p.userId, i);
        await decide(p);
      }
      await sweepPush(db, { now: () => minutes(NOON, 0.5) });
      expect(await states(p.userId)).toEqual(["sent", "sent", "sent", "folded", "folded"]);
      await sweepPush(db, { now: () => minutes(NOON, 2) });
      await sweepPush(db, { now: () => minutes(NOON, 3) });
      await sendAll(p, minutes(NOON, 3));
      expect(sentTo(d.endpoint)).toHaveLength(4);
      expect(sentTo(d.endpoint).at(-1)).toMatchObject({
        title: "2 more notifications in the CRM",
        navigate: `${APP}/en/notifications`,
      });
    });

    it("drops folded notices when no device is left, and waits out held hours", async () => {
      const gone = await person();
      const later = await person();
      for (const p of [gone, later]) {
        await turnOn(p);
        await change(p, { burstLimit: 3 });
        for (let i = 0; i < 4; i += 1) {
          await notify(p.userId, i);
          await decide(p);
        }
      }
      await removePushDevice(db, gone.self, { deviceId: (await deviceIds(gone))[0]! });
      await change(later, { quietMode: "hold" });
      await sweepPush(db, { now: () => NIGHT });
      expect((await states(gone.userId)).at(-1)).toBe("dropped");
      expect((await states(later.userId)).at(-1)).toBe("folded");
      await sweepPush(db, { now: () => MORNING });
      expect((await states(later.userId)).at(-1)).toBe("summarized");
    });
  });

  describe("the push service's answer", () => {
    it("removes a device that is gone and leaves the others", async () => {
      const p = await person();
      const dead = await turnOn(p);
      const alive = await turnOn(p);
      fake.answers.set(dead.endpoint, "gone");
      await notify(p.userId);
      await decide(p);
      expect((await sendAll(p)).sort()).toEqual(["gone", "sent"]);
      expect(await deviceIds(p)).toEqual([alive.deviceId]);
    });

    it("repeats only the busy device", async () => {
      const p = await person();
      const busy = await turnOn(p);
      const fine = await turnOn(p);
      fake.answers.set(busy.endpoint, "busy");
      await notify(p.userId);
      await decide(p);
      const queued = await pushEvents(p.userId);
      const first = await Promise.allSettled(queued.map((e) => sendOne(e)));
      expect(first.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      fake.answers.delete(busy.endpoint);
      expect((await sendAll(p)).sort()).toEqual(["duplicate", "sent"]);
      expect(sentTo(busy.endpoint)).toHaveLength(1);
      expect(sentTo(fine.endpoint)).toHaveLength(1);
    });

    it("keeps the device and does not repeat a refused push", async () => {
      const p = await person();
      const d = await turnOn(p);
      fake.answers.set(d.endpoint, "refused");
      await notify(p.userId);
      await decide(p);
      const [event] = await pushEvents(p.userId);
      expect(await sendOne(event)).toEqual({ outcome: "refused", status: 413 });
      expect(await sendOne(event)).toEqual({ outcome: "duplicate" });
      expect(await deviceIds(p)).toEqual([d.deviceId]);
    });
  });

  describe("devices", () => {
    it("shows the person's own devices without the address, and audits without it", async () => {
      const p = await person();
      const d = await turnOn(p);
      const devices = await listMyPushDevices(db, p.self);
      expect(devices).toEqual([
        { id: d.deviceId, browser: "Chrome", os: "Windows", createdAt: NOON.toISOString() },
      ]);
      await removePushDevice(db, p.self, { deviceId: d.deviceId });
      const { rows } = await db.execute<{ action: string; after: unknown }>(sql`
        SELECT action, after FROM audit.audit_log
         WHERE entity_id = ${p.userId} AND action LIKE 'notifications.push.%' ORDER BY id`);
      expect(rows).toEqual([
        { action: "notifications.push.device_on", after: { device: "Chrome, Windows" } },
        { action: "notifications.push.device_off", after: { device: "Chrome, Windows" } },
      ]);
    });

    it("refuses an address that is not a browser maker's push service", async () => {
      const p = await person();
      await expect(
        savePushDevice(db, p.self, { ...browser(), endpoint: "https://10.0.0.5/x" }),
      ).rejects.toThrow();
      expect(await deviceIds(p)).toEqual([]);
    });

    it("never touches someone else's device", async () => {
      const p = await person();
      const other = await person();
      const d = await turnOn(other);
      const id = { deviceId: d.deviceId };
      await expect(removePushDevice(db, p.self, id)).rejects.toMatchObject({ code: "not_found" });
      await expect(sendTestPush(db, p.self, id)).rejects.toMatchObject({ code: "not_found" });
      expect(await syncPushDevice(db, p.self, { ...browser(), ...id })).toBeNull();
      expect(await deviceIds(other)).toEqual([d.deviceId]);
    });

    it("keeps ten devices, dropping the longest unused", async () => {
      const p = await person();
      const first = await turnOn(p, "ru", minutes(NOON, -100));
      for (let i = 0; i < 10; i += 1) await turnOn(p, "ru", minutes(NOON, i));
      const ids = await deviceIds(p);
      expect(ids).toHaveLength(10);
      expect(ids).not.toContain(first.deviceId);
    });

    it("moves a shared browser to whoever turns it on or signs in there", async () => {
      const p = await person();
      const q = await person();
      const r = await person();
      const { deviceId, ...b } = await turnOn(p);
      const second = await savePushDevice(db, q.self, b);
      expect(await deviceIds(p)).toEqual([]);
      expect(await deviceIds(q)).toEqual([second.deviceId]);
      expect(await syncPushDevice(db, r.self, { ...b, deviceId })).toBeNull();
      const third = await syncPushDevice(db, r.self, { ...b, ...second });
      expect(await deviceIds(q)).toEqual([]);
      expect(await deviceIds(r)).toEqual([third!.deviceId]);
    });

    it("two tabs that sync at once agree on the device", async () => {
      const p = await person();
      const q = await person();
      const { deviceId, ...b } = await turnOn(p);
      const tabs = await Promise.all(
        [1, 2, 3].map(() => syncPushDevice(db, q.self, { ...b, deviceId })),
      );
      const [id] = await deviceIds(q);
      expect(tabs).toEqual([{ deviceId: id }, { deviceId: id }, { deviceId: id }]);
      // Turning it on again keeps the id and the test's minute.
      await sendTestPush(db, q.self, { deviceId: id! }, { now: () => NOON });
      expect(await savePushDevice(db, q.self, b)).toEqual({ deviceId: id });
      await expect(
        sendTestPush(db, q.self, { deviceId: id! }, { now: () => NOON }),
      ).rejects.toMatchObject({ code: "rate_limited" });
    });

    it("never keeps more than ten devices, even saved at once", async () => {
      const p = await person();
      await Promise.all(Array.from({ length: 14 }, () => savePushDevice(db, p.self, browser())));
      expect(await deviceIds(p)).toHaveLength(10);
    });

    it("refuses a key that is not on the curve", async () => {
      const p = await person();
      await expect(
        savePushDevice(db, p.self, { ...browser(), p256dh: `B${"A".repeat(86)}` }),
      ).rejects.toThrow();
    });

    it("takes over a changed address, language and session on a visit", async () => {
      const p = await person();
      const d = await turnOn(p, "ru");
      const stale = await turnOn(p, "ru");
      const session = await sessionOf(p);
      const { deviceId: _stale, ...b } = stale;
      const synced = await syncPushDevice(
        db,
        { ...p.self, sessionId: session },
        { ...b, locale: "en", deviceId: d.deviceId },
      );
      expect(synced).toEqual({ deviceId: d.deviceId });
      const { rows } = await db.execute(sql`
        SELECT id, endpoint, locale, session_id FROM notifications.push_subscription
         WHERE user_id = ${p.userId}`);
      expect(rows).toEqual([
        { id: d.deviceId, endpoint: stale.endpoint, locale: "en", session_id: session },
      ]);
    });

    it("sends a test to one device, once a minute", async () => {
      const p = await person();
      const d = await turnOn(p, "en");
      const id = { deviceId: d.deviceId };
      await sendTestPush(db, p.self, id, { now: () => NOON });
      await expect(
        sendTestPush(db, p.self, id, { now: () => minutes(NOON, 0.5) }),
      ).rejects.toMatchObject({ code: "rate_limited", retryAfterSeconds: 30 });
      await sendTestPush(db, p.self, id, { now: () => minutes(NOON, 1) });
      expect(await sendAll(p)).toEqual(["sent", "sent"]);
      expect(sentTo(d.endpoint)[0]).toMatchObject({ title: "Notifications work" });
    });

    it("forgets a device not seen for 60 days and notices older than 30", async () => {
      const p = await person();
      await turnOn(p);
      await notify(p.userId);
      await decide(p);
      await sweepPush(db, { now: () => minutes(NOON, 59 * 1440) });
      expect(await deviceIds(p)).toHaveLength(1);
      expect(await states(p.userId)).toEqual([]);
      await sweepPush(db, { now: () => minutes(NOON, 61 * 1440) });
      expect(await deviceIds(p)).toEqual([]);
      expect(await sendAll(p)).toEqual([]);
    });
  });

  describe("access that ends", () => {
    async function onSession(p: Person) {
      const sessionId = await sessionOf(p);
      const { deviceId } = await savePushDevice(db, { ...p.self, sessionId }, browser());
      return { sessionId, deviceId };
    }

    it("removes only the ended session's device", async () => {
      const p = await person();
      const lost = await onSession(p);
      const kept = await onSession(p);
      await endUserSession(db, admin, { userId: p.userId, sessionId: lost.sessionId });
      expect(await deviceIds(p)).toEqual([kept.deviceId]);
    });

    it("a save from a session that was just ended is refused", async () => {
      const p = await person();
      const { sessionId } = await onSession(p);
      await endUserSession(db, admin, { userId: p.userId, sessionId });
      await expect(savePushDevice(db, { ...p.self, sessionId }, browser())).rejects.toMatchObject({
        code: "forbidden",
      });
      expect(await deviceIds(p)).toEqual([]);
    });

    it("Sign Out Everywhere removes all but the admin's own current device", async () => {
      const p = await person();
      await onSession(p);
      await turnOn(p);
      await forgetTrustedDevices(db, admin, { userId: p.userId, reason: "lost phone" });
      expect(await deviceIds(p)).toEqual([]);

      const own: Person = { userId: admin.userId, self: admin };
      const current = await onSession(own);
      await onSession(own);
      await turnOn(own);
      await forgetTrustedDevices(
        db,
        { ...admin, sessionId: current.sessionId },
        { userId: admin.userId, reason: "lost phone" },
      );
      expect(await deviceIds(own)).toEqual([current.deviceId]);
    });

    it("deactivation removes every device", async () => {
      const p = await person();
      await onSession(p);
      await turnOn(p);
      await deactivateUser(db, admin, { userId: p.userId, reason: "left the company" });
      const { rows } = await db.execute(
        sql`SELECT 1 FROM notifications.push_subscription WHERE user_id = ${p.userId}`,
      );
      expect(rows).toEqual([]);
    });
  });

  describe("opening a notice", () => {
    it("marks it read and answers its page; someone else's is not found", async () => {
      const p = await person();
      const other = await person();
      await notify(p.userId);
      const { rows } = await db.execute<{ id: string }>(
        sql`SELECT id FROM notifications.notification WHERE user_id = ${p.userId}`,
      );
      const id = rows[0]!.id;
      await expect(openMyNotice(db, other.self, id)).rejects.toMatchObject({ code: "not_found" });
      const read = () =>
        db.execute<{ read_at: Date | null }>(
          sql`SELECT read_at FROM notifications.notification WHERE id = ${id}`,
        );
      expect((await read()).rows[0]!.read_at).toBeNull();
      expect((await openMyNotice(db, p.self, id)).href).toMatch(/^\/procurement/);
      expect((await read()).rows[0]!.read_at).not.toBeNull();
    });
  });

  it("keeps the saved Push choice when an older tab saves without it", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    await change(p, { categories: settings.categories.map((c) => ({ ...c, push: false })) });
    await saveMyNoticeSettings(db, p.self, {
      ...settings,
      categories: settings.categories.map(({ push: _push, ...c }) => c),
    });
    const after = await getMyNoticeSettings(db, p.self);
    expect(after.categories.every((c) => !c.push && c.bell && c.telegram)).toBe(true);
  });
});
