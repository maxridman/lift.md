import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeTelegram } from "../../src/integrations/telegram/fake";
import {
  getMyNoticeSettings,
  notifyPermissionHolders,
  notifyUsers,
  saveMyNoticeSettings,
} from "../../src/modules/notifications";
import {
  sendBellNotice,
  sendOutbound,
  sendTaskNotice,
  sweepNotices,
} from "../../src/modules/telegram";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * CRM notices in Telegram (ADR-097, Max 2026-12-19): every bell notice also
 * reaches the person's private chat, under their own settings per kind,
 * their quiet hours and their burst limit.
 */
const APP = "https://crm.lift.md";
// Chisinau is UTC+2 in December: 12:00 local.
const NOON = new Date("2026-12-21T10:00:00Z");
const minutes = (from: Date, m: number) => new Date(from.getTime() + m * 60_000);

describeWithDb("CRM notices in Telegram (ADR-097)", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let tgId = 70_000;
  const fake = createFakeTelegram();

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  /** A procurement person, linked to Telegram (Russian unless said otherwise). */
  async function person(options: { linked?: boolean; locale?: "ro" | "ru" } = {}) {
    const userId = await createUser(db, { role: "procurement" });
    const tg = ++tgId;
    if (options.linked !== false) {
      await db.execute(sql`
        INSERT INTO telegram.user_link (id, user_id, tg_user_id, tg_name, bot_locale)
        VALUES (${newId()}, ${userId}, ${tg}, 'Test', ${options.locale ?? "ru"})`);
    }
    const self = actor(userId, "procurement", [
      "identity.self.manage",
      "procurement.manage",
      "procurement.read",
      "tenders.read",
      "tenders.decide",
      "tenders.bid",
      "projects.read",
    ]);
    return { userId, tg, self };
  }

  const requestCreated = (userIds: string[], n = 1) =>
    db.transaction((tx) =>
      notifyUsers(tx, admin, {
        template: "procurement.request.created",
        userIds,
        data: { requestId: newId(), number: `CA-${String(1000 + n)}` },
      }),
    );

  /** The Telegram events written for a person, oldest first. */
  async function noticeEvents(userId: string) {
    const { rows } = await db.execute<{ event_id: string; payload: Record<string, unknown> }>(sql`
      SELECT event_id, payload FROM platform.outbox
       WHERE event_type = 'notifications.notice.created.v1' AND payload->>'userId' = ${userId}
       ORDER BY id`);
    return rows;
  }

  async function sendAll(userId: string, now: Date) {
    const outcomes = [];
    for (const e of await noticeEvents(userId)) {
      outcomes.push(
        await sendBellNotice(
          db,
          { appUrl: APP, now: () => now },
          { eventId: e.event_id, payload: e.payload },
        ),
      );
    }
    return outcomes;
  }

  async function flush(now: Date) {
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM telegram.outbound WHERE sent_at IS NULL AND failed_at IS NULL
       ORDER BY created_at, id`);
    for (const r of rows) {
      await sendOutbound(db, { gateway: fake, now: () => now }, { outboundId: r.id });
    }
  }

  /** The person chooses to hold notices until quiet hours end (the default is silent). */
  async function holdAtNight(p: { self: Parameters<typeof getMyNoticeSettings>[1] }) {
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, { ...settings, quietMode: "hold" });
  }

  const sentTo = (tg: number) => fake.sent.filter((m) => m.chatId === tg);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("sends the bell's words with an Open in CRM button, once", async () => {
    const p = await person();
    expect(await requestCreated([p.userId])).toBe(1);
    const [event] = await noticeEvents(p.userId);
    expect(event!.payload).toMatchObject({ template: "procurement.request.created" });
    expect(event!.payload.notificationId).toEqual(expect.any(String));
    const job = { eventId: event!.event_id, payload: event!.payload };
    expect(await sendBellNotice(db, { appUrl: APP, now: () => NOON }, job)).toBe("sent");
    expect(await sendBellNotice(db, { appUrl: APP, now: () => NOON }, job)).toBe("duplicate");
    await flush(NOON);
    const messages = sentTo(p.tg);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.text).toMatch(/^🔔 .+\n.*CA-1001/);
    const button = messages[0]!.keyboard![0]![0]!;
    expect(button.text).toBe("Открыть в CRM");
    expect(button.url).toMatch(
      /^https:\/\/crm\.lift\.md\/ru\/procurement\/requests\/[0-9a-f-]{36}$/,
    );
  });

  it.each([
    [
      "billing.act_edits.sent",
      { month: "2026-12", count: 3 },
      /3.*декабр/i,
      "/servicing/act-edits",
    ],
    [
      "billing.act_edits.decided",
      { month: "2026-12", approved: 2, returned: 1 },
      /2.*1/,
      "/billing/acts?month=2026-12",
    ],
    ["billing.payments.mismatch", { count: 4 }, /4/, ""],
    ["sales.milestone.due", { count: 5 }, /5/, "/billing/milestones"],
    [
      "billing.email.failed",
      { reference: "SoW 12/2026", statementId: "0190a3c2-7c1d-7f00-8000-000000000001" },
      /SoW 12\/2026/,
      "/billing/statements/0190a3c2-7c1d-7f00-8000-000000000001",
    ],
  ] as const)("tells accounting's news in words with its own page: %s", async (...row) => {
    const [template, data, words, path] = row;
    const userId = await createUser(db, { role: "global_admin" });
    const tg = ++tgId;
    await db.execute(sql`
      INSERT INTO telegram.user_link (id, user_id, tg_user_id, tg_name, bot_locale)
      VALUES (${newId()}, ${userId}, ${tg}, 'Test', 'ru')`);
    await db.transaction((tx) =>
      notifyUsers(tx, admin, { template, userIds: [userId], data } as Parameters<
        typeof notifyUsers
      >[2]),
    );
    expect(await sendAll(userId, NOON)).toEqual(["sent"]);
    await flush(NOON);
    const [message] = sentTo(tg);
    expect(message!.text.replace(/\n/g, " ")).toMatch(words);
    expect(message!.keyboard![0]![0]!.url).toBe(`${APP}/ru${path}`);
  });

  it("puts the link in the text when the CRM is not on https", async () => {
    const p = await person({ locale: "ro" });
    await requestCreated([p.userId], 2);
    const [event] = await noticeEvents(p.userId);
    await sendBellNotice(
      db,
      { appUrl: "http://localhost:3000", now: () => NOON },
      { eventId: event!.event_id, payload: event!.payload },
    );
    await flush(NOON);
    const [message] = sentTo(p.tg);
    expect(message!.keyboard).toBeUndefined();
    expect(message!.text).toMatch(/\nhttp:\/\/localhost:3000\/ro\/procurement\/requests\//);
  });

  it("sends nothing to someone unlinked, deactivated or without the right", async () => {
    const unlinked = await person({ linked: false });
    await requestCreated([unlinked.userId]);
    expect(await sendAll(unlinked.userId, NOON)).toEqual(["unlinked"]);

    const gone = await person();
    await requestCreated([gone.userId]);
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone.userId}`,
    );
    expect(await sendAll(gone.userId, NOON)).toEqual(["no_access"]);

    // A role that lost the right after the bell was written hears nothing.
    const moved = await person();
    await requestCreated([moved.userId]);
    await db.execute(
      sql`UPDATE identity."user" SET role_code = 'technician' WHERE id = ${moved.userId}`,
    );
    expect(await sendAll(moved.userId, NOON)).toEqual(["no_access"]);
    expect(sentTo(unlinked.tg).length + sentTo(gone.tg).length + sentTo(moved.tg).length).toBe(0);
  });

  it("follows the switches per kind: bell off writes no bell row, Telegram off sends nothing", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    expect(settings.categories.map((c) => c.category)).toEqual(["tasks", "procurement", "tenders"]);
    expect(settings).toMatchObject({
      quietEnabled: true,
      quietFrom: 1200,
      quietTo: 480,
      burstLimit: 5,
    });
    await saveMyNoticeSettings(
      db,
      p.self,
      {
        ...settings,
        categories: settings.categories.map((c) =>
          c.category === "procurement"
            ? { ...c, bell: false }
            : c.category === "tenders"
              ? { ...c, telegram: false }
              : c,
        ),
      },
      { now: () => NOON },
    );
    await requestCreated([p.userId]);
    const { rows: bell } = await db.execute(
      sql`SELECT 1 FROM notifications.notification WHERE user_id = ${p.userId}`,
    );
    expect(bell).toHaveLength(0);
    const [procurement] = await noticeEvents(p.userId);
    expect(procurement!.payload.notificationId).toBeNull();
    expect(await sendAll(p.userId, NOON)).toEqual(["sent"]);

    await db.transaction((tx) =>
      notifyPermissionHolders(tx, admin, {
        template: "tenders.suggestions.new",
        data: { count: 3 },
      }),
    );
    const events = await noticeEvents(p.userId);
    expect(events).toHaveLength(2);
    expect(
      await sendBellNotice(
        db,
        { appUrl: APP, now: () => NOON },
        { eventId: events[1]!.event_id, payload: events[1]!.payload },
      ),
    ).toBe("switched_off");
    const { rows: tenderBell } = await db.execute(
      sql`SELECT 1 FROM notifications.notification
           WHERE user_id = ${p.userId} AND template = 'tenders.suggestions.new'`,
    );
    expect(tenderBell).toHaveLength(1);
  });

  it("refuses a kind the person cannot receive, bad hours, and a caller without the right", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    await expect(
      saveMyNoticeSettings(db, p.self, {
        ...settings,
        categories: [{ category: "billing", bell: false, telegram: false }],
      }),
    ).rejects.toThrow();
    await expect(
      saveMyNoticeSettings(db, p.self, { ...settings, quietFrom: 600, quietTo: 600 }),
    ).rejects.toThrow();
    await expect(
      saveMyNoticeSettings(db, p.self, { ...settings, quietFrom: 615 }),
    ).rejects.toThrow();
    const noSelf = actor(p.userId, "procurement", ["procurement.manage"]);
    await expect(getMyNoticeSettings(db, noSelf)).rejects.toThrow();
    await expect(saveMyNoticeSettings(db, noSelf, settings)).rejects.toThrow();
    const worker = systemActor("worker:x", ["identity.self.manage"], { requestId: newId() });
    await expect(getMyNoticeSettings(db, worker)).rejects.toThrow();
  });

  it("leaves tasks given and task reminders to their own message with buttons", async () => {
    const p = await person();
    await db.transaction((tx) =>
      notifyUsers(tx, admin, {
        template: "tasks.task.assigned",
        userIds: [p.userId],
        data: { taskId: newId(), title: "Check the door" },
      }),
    );
    expect(await sendAll(p.userId, NOON)).toEqual(["own_message"]);
  });

  it("sends a night notice at once without sound by default (Max 2026-12-19)", async () => {
    const p = await person();
    expect((await getMyNoticeSettings(db, p.self)).quietMode).toBe("silent");
    await requestCreated([p.userId]);
    const night = new Date("2026-12-21T20:00:00Z"); // 22:00 Chisinau
    expect(await sendAll(p.userId, night)).toEqual(["sent"]);
    await flush(night);
    expect(sentTo(p.tg)).toHaveLength(1);
    expect(sentTo(p.tg)[0]!.silent).toBe(true);
    // In the day the same notice rings.
    await requestCreated([p.userId], 2);
    await sendAll(p.userId, NOON);
    await flush(NOON);
    expect(sentTo(p.tg).at(-1)!.silent).toBeUndefined();
  });

  it("holds a night notice until the quiet hours end, then sends it", async () => {
    const p = await person();
    await holdAtNight(p);
    await requestCreated([p.userId]);
    const night = new Date("2026-12-21T20:00:00Z"); // 22:00 Chisinau
    expect(await sendAll(p.userId, night)).toEqual(["held"]);
    await flush(night);
    expect(sentTo(p.tg)).toHaveLength(0);
    // 07:59 Chisinau: still quiet.
    await sweepNotices(db, { appUrl: APP, now: () => new Date("2026-12-22T05:59:00Z") });
    await flush(night);
    expect(sentTo(p.tg)).toHaveLength(0);
    const morning = new Date("2026-12-22T06:00:00Z");
    expect((await sweepNotices(db, { appUrl: APP, now: () => morning })).released).toBe(1);
    await flush(morning);
    expect(sentTo(p.tg)).toHaveLength(1);
    expect(sentTo(p.tg)[0]!.text).toContain("CA-1001");
  });

  it("sends at once at night when the person turned quiet hours off", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, { ...settings, quietEnabled: false });
    await requestCreated([p.userId]);
    expect(await sendAll(p.userId, new Date("2026-12-21T21:00:00Z"))).toEqual(["sent"]);
  });

  it("saves a choice for every kind of notice", async () => {
    const p = await person();
    const all = { ...p.self, permissions: new Set(PERMISSION_CODES) };
    const settings = await getMyNoticeSettings(db, all);
    expect(settings.categories.map((c) => c.category)).toContain("files");
    const off = settings.categories.map((c) => ({ ...c, bell: false }));
    const saved = await saveMyNoticeSettings(db, all, { ...settings, categories: off });
    expect(saved.categories.every((c) => !c.bell)).toBe(true);
  });

  it("drops a held notice when the person loses the right overnight", async () => {
    const p = await person();
    await holdAtNight(p);
    await requestCreated([p.userId]);
    expect(await sendAll(p.userId, new Date("2026-12-21T20:00:00Z"))).toEqual(["held"]);
    await db.execute(
      sql`UPDATE identity."user" SET role_code = 'technician' WHERE id = ${p.userId}`,
    );
    const morning = new Date("2026-12-22T06:00:00Z");
    await sweepNotices(db, { appUrl: APP, now: () => morning });
    await flush(morning);
    expect(sentTo(p.tg)).toHaveLength(0);
    const { rows } = await db.execute<{ state: string }>(
      sql`SELECT state FROM telegram.notice WHERE user_id = ${p.userId}`,
    );
    expect(rows.map((r) => r.state)).toEqual(["dropped"]);
  });

  it("folds notices past the person's limit into one 'N more' message", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, { ...settings, burstLimit: 3 });
    for (let i = 0; i < 7; i += 1) await requestCreated([p.userId], i);
    expect(await sendAll(p.userId, NOON)).toEqual([
      "sent",
      "sent",
      "sent",
      "folded",
      "folded",
      "folded",
      "folded",
    ]);
    // The burst is still going: no summary yet.
    const soon = minutes(NOON, 0.5);
    expect((await sweepNotices(db, { appUrl: APP, now: () => soon })).summaries).toBe(0);
    const later = minutes(NOON, 2);
    expect((await sweepNotices(db, { appUrl: APP, now: () => later })).summaries).toBe(1);
    expect((await sweepNotices(db, { appUrl: APP, now: () => later })).summaries).toBe(0);
    await flush(later);
    const messages = sentTo(p.tg);
    expect(messages).toHaveLength(4);
    expect(messages[3]!.text).toBe("🔔 Ещё 4 уведомления ждут в CRM.");
    expect(messages[3]!.keyboard![0]![0]!.url).toBe("https://crm.lift.md/ru");
    // Ten minutes on, the limit is free again.
    await requestCreated([p.userId], 9);
    const last = (await noticeEvents(p.userId)).at(-1)!;
    expect(
      await sendBellNotice(
        db,
        { appUrl: APP, now: () => minutes(NOON, 11) },
        { eventId: last.event_id, payload: last.payload },
      ),
    ).toBe("sent");
  });

  it("sends every notice without a limit", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, { ...settings, burstLimit: null });
    for (let i = 0; i < 12; i += 1) await requestCreated([p.userId], i);
    const outcomes = await sendAll(p.userId, NOON);
    expect(outcomes).toHaveLength(12);
    expect(outcomes.every((o) => o === "sent")).toBe(true);
  });

  it("applies the Tasks switch and quiet hours to task messages (ADR-089)", async () => {
    const p = await person();
    const settings = await getMyNoticeSettings(db, p.self);
    const task = (kind: "assigned" | "reminder") => ({
      eventId: newId(),
      payload: { taskId: newId(), userId: p.userId, title: "Order rails", dueOn: null, kind },
    });
    await db.execute(
      sql`UPDATE identity."user" SET role_code = 'technician' WHERE id = ${p.userId}`,
    );
    expect(await sendTaskNotice(db, task("assigned"), { now: () => NOON })).toBe("sent");
    // The message names who gave the task (Max 2026-12-19).
    const giver = await createUser(db, { role: "global_admin" });
    const given = task("assigned");
    expect(
      await sendTaskNotice(
        db,
        { ...given, payload: { ...given.payload, fromUserId: giver } },
        { now: () => minutes(NOON, 1) },
      ),
    ).toBe("sent");
    await flush(minutes(NOON, 1));
    expect(sentTo(p.tg).at(-1)!.text).toBe(
      `📋 Новая задача от Test ${giver.slice(-6)}: Order rails`,
    );
    await saveMyNoticeSettings(db, p.self, { ...settings, quietMode: "hold" });
    expect(
      await sendTaskNotice(db, task("assigned"), {
        now: () => new Date("2026-12-21T20:30:00Z"),
      }),
    ).toBe("held");
    await saveMyNoticeSettings(db, p.self, {
      ...settings,
      categories: settings.categories
        .filter((c) => c.category === "tasks")
        .map((c) => ({ ...c, telegram: false })),
    });
    expect(await sendTaskNotice(db, task("reminder"), { now: () => NOON })).toBe("switched_off");
  });

  it("drops a held notice whose kind was switched off in Telegram overnight", async () => {
    const p = await person();
    await holdAtNight(p);
    await requestCreated([p.userId]);
    expect(await sendAll(p.userId, new Date("2026-12-21T20:00:00Z"))).toEqual(["held"]);
    const settings = await getMyNoticeSettings(db, p.self);
    await saveMyNoticeSettings(db, p.self, {
      ...settings,
      categories: settings.categories.map((c) =>
        c.category === "procurement" ? { ...c, telegram: false } : c,
      ),
    });
    const morning = new Date("2026-12-22T06:00:00Z");
    await sweepNotices(db, { appUrl: APP, now: () => morning });
    await flush(morning);
    expect(sentTo(p.tg)).toHaveLength(0);
    const { rows } = await db.execute<{ state: string }>(
      sql`SELECT state FROM telegram.notice WHERE user_id = ${p.userId}`,
    );
    expect(rows.map((r) => r.state)).toEqual(["dropped"]);
  });

  it("keeps the 'N more' message for after quiet hours, and drops it for someone deactivated", async () => {
    const late = await person();
    const settings = await getMyNoticeSettings(db, late.self);
    await saveMyNoticeSettings(db, late.self, { ...settings, burstLimit: 3, quietMode: "hold" });
    for (let i = 0; i < 4; i += 1) await requestCreated([late.userId], i);
    const before8pm = new Date("2026-12-21T17:58:00Z"); // 19:58 Chisinau
    expect(await sendAll(late.userId, before8pm)).toEqual(["sent", "sent", "sent", "folded"]);
    const after8pm = new Date("2026-12-21T18:01:00Z");
    expect((await sweepNotices(db, { appUrl: APP, now: () => after8pm })).summaries).toBe(0);
    const morning = new Date("2026-12-22T06:00:00Z");
    expect((await sweepNotices(db, { appUrl: APP, now: () => morning })).summaries).toBe(1);
    await flush(morning);
    expect(sentTo(late.tg).at(-1)!.text).toContain("1");

    const gone = await person();
    const goneSettings = await getMyNoticeSettings(db, gone.self);
    await saveMyNoticeSettings(db, gone.self, { ...goneSettings, burstLimit: 3 });
    for (let i = 0; i < 4; i += 1) await requestCreated([gone.userId], i);
    await sendAll(gone.userId, NOON);
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone.userId}`,
    );
    expect((await sweepNotices(db, { appUrl: APP, now: () => minutes(NOON, 2) })).summaries).toBe(
      0,
    );
    const { rows } = await db.execute<{ state: string }>(
      sql`SELECT state FROM telegram.notice WHERE user_id = ${gone.userId} AND state <> 'sent'`,
    );
    expect(rows.map((r) => r.state)).toEqual(["dropped"]);
  });

  it("gives relay alerts no Telegram copy, so a broken queue can't chain alerts", async () => {
    await db.transaction((tx) =>
      notifyPermissionHolders(
        tx,
        systemActor("worker:outbox.relay", ["admin.jobs.read"], { requestId: newId() }),
        { template: "platform.outbox.gave_up", data: { eventType: "telegram.outbound.queued.v1" } },
      ),
    );
    const { rows } = await db.execute(sql`
      SELECT 1 FROM platform.outbox
       WHERE event_type = 'notifications.notice.created.v1'
         AND payload->>'template' = 'platform.outbox.gave_up'`);
    expect(rows).toHaveLength(0);
  });

  it("cuts a very long title so the notice still goes out", async () => {
    const p = await person();
    await db.transaction((tx) =>
      notifyPermissionHolders(tx, admin, {
        template: "tenders.tender.changed",
        data: { tenderId: newId(), title: "Ascensoare ".repeat(18) },
      }),
    );
    const outcomes = await sendAll(p.userId, NOON);
    expect(outcomes.at(-1)).toBe("sent");
  });
});
