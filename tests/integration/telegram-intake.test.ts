import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeTelegram } from "../../src/integrations/telegram/fake";
import {
  approveTelegramGroup,
  blockTelegramGroup,
  createLinkCode,
  getMyTelegramLink,
  handleWebhook,
  listTelegramGroups,
  listLinkedTelegram,
  listTelegramUsers,
  processUpdate,
  sendOutbound,
  sweepTelegramInbox,
  unlinkMyTelegram,
  unlinkTelegramUser,
} from "../../src/modules/telegram";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound, RateLimited } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M5 phases 2-3 (ADR-063): the webhook inbox, group approval with a
 * context, account linking by one-time code, and what the bot says back.
 */
const SECRET = "s".repeat(40);
const GROUP = -100_200_300;

describeWithDb("telegram intake: webhook, groups, links", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let tech: UserActor;
  let installer: UserActor;
  let updateId = 1_000;
  let messageId = 1;
  const now = new Date("2026-12-14T08:00:00Z");

  const actor = (userId: string, role: UserActor["role"], perms: PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", [
      "identity.self.manage",
      "telegram.chats.manage",
      "telegram.users.read",
    ]);
    tech = actor(await createUser(db, { role: "technician" }), "technician", [
      "identity.self.manage",
    ]);
    installer = actor(await createUser(db, { role: "installation" }), "installation", [
      "identity.self.manage",
    ]);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    handleWebhook(
      new Request("http://localhost/api/v1/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      { db: () => db, secret: SECRET },
    );
  const signed = { "x-telegram-bot-api-secret-token": SECRET };

  async function deliver(update: Record<string, unknown>, at = now) {
    const id = ++updateId;
    expect((await post({ update_id: id, ...update }, signed)).status).toBe(200);
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'telegram.update.received.v1' AND aggregate_id = ${String(id)}`);
    return processUpdate(db, { now: () => at }, { updateId: id, eventId: rows[0]!.event_id });
  }

  const person = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    is_bot: false,
    first_name: `Person${id}`,
    ...extra,
  });
  const groupChat = { id: GROUP, type: "supergroup", title: "Mentenanță" };
  const privateChat = (id: number) => ({ id, type: "private" });
  const say = (from: ReturnType<typeof person>, chat: Record<string, unknown>, text?: string) => ({
    message: { message_id: ++messageId, date: 1, chat, from, ...(text ? { text } : {}) },
  });

  async function queued(chatId: number): Promise<{ id: string; text: string }[]> {
    const { rows } = await db.execute<{ id: string; text: string }>(sql`
      SELECT id, text FROM telegram.outbound WHERE tg_chat_id = ${chatId} ORDER BY created_at, id`);
    return rows;
  }

  async function audits(action: string): Promise<number> {
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log WHERE action = ${action}`);
    return rows[0]!.n;
  }

  describe("webhook", () => {
    it("exists only with a secret and checks it", async () => {
      const unset = await handleWebhook(
        new Request("http://localhost/x", { method: "POST", body: "{}" }),
        { db: () => db, secret: undefined },
      );
      expect(unset.status).toBe(404);
      expect((await post({ update_id: 1 })).status).toBe(401);
      expect(
        (await post({ update_id: 1 }, { "x-telegram-bot-api-secret-token": "wrong" })).status,
      ).toBe(401);
    });

    it("refuses oversized and non-JSON bodies", async () => {
      expect((await post("x".repeat(1_000_001), signed)).status).toBe(413);
      expect((await post("{nope", signed)).status).toBe(400);
    });

    it("stores each update once and answers 200 to repeats and junk", async () => {
      expect((await post({ update_id: 999, message: {} }, signed)).status).toBe(200);
      expect((await post({ update_id: 999, message: {} }, signed)).status).toBe(200);
      expect((await post({ hello: 1 }, signed)).status).toBe(200);
      const { rows } = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM platform.outbox
         WHERE event_type = 'telegram.update.received.v1' AND aggregate_id = '999'`);
      expect(rows[0]!.n).toBe(1);
    });

    it("marks an unusable update invalid", async () => {
      expect((await deliver({ message: { message_id: "x" } })).outcome).toBe("invalid");
    });
  });

  describe("groups", () => {
    it("registers a new group as pending, tells the admins and the group", async () => {
      const joined = await deliver({
        my_chat_member: { chat: groupChat, from: person(1), new_chat_member: { status: "member" } },
      });
      expect(joined.outcome).toBe("bot_joined");
      expect(await listTelegramGroups(db, admin)).toEqual([
        expect.objectContaining({ title: "Mentenanță", status: "pending", context: null }),
      ]);
      const { rows } = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM notifications.notification
         WHERE template = 'telegram.chat.pending' AND user_id = ${admin.userId}`);
      expect(rows[0]!.n).toBe(1);
      expect(await queued(GROUP)).toHaveLength(1);
      // Removed and added again: no second bell or hello.
      await deliver({
        my_chat_member: { chat: groupChat, from: person(1), new_chat_member: { status: "left" } },
      });
      expect((await listTelegramGroups(db, admin))[0]!.botMember).toBe("left");
      await deliver({
        my_chat_member: {
          chat: groupChat,
          from: person(1),
          new_chat_member: { status: "administrator" },
        },
      });
      expect(await queued(GROUP)).toHaveLength(1);
      expect((await listTelegramGroups(db, admin))[0]!.botMember).toBe("member");
    });

    it("keeps nothing from a group until it is approved", async () => {
      expect((await deliver(say(person(7), groupChat, "lift 12 stopped"))).outcome).toBe(
        "chat_not_approved",
      );
      expect(await queued(GROUP)).toHaveLength(1);
    });

    it("approves with a context, audits it and tells the group once", async () => {
      const [group] = await listTelegramGroups(db, admin);
      await expect(
        approveTelegramGroup(db, tech, { chatId: group!.id, context: "maintenance" }),
      ).rejects.toBeInstanceOf(Forbidden);
      const decide = () =>
        approveTelegramGroup(
          db,
          admin,
          { chatId: group!.id, context: "maintenance" },
          { now: () => now },
        );
      await decide();
      await decide();
      expect((await listTelegramGroups(db, admin))[0]).toMatchObject({
        status: "approved",
        context: "maintenance",
      });
      const texts = (await queued(GROUP)).map((r) => r.text);
      expect(texts).toHaveLength(2);
      expect(texts[1]).toContain("mentenanță");
      expect(await audits("telegram.chat.approve")).toBe(1);
      await expect(
        approveTelegramGroup(db, admin, { chatId: newId(), context: "installation" }),
      ).rejects.toBeInstanceOf(NotFound);
    });

    it("hints an unlinked sender at most once a day, in their language", async () => {
      const stranger = person(8, { language_code: "ru" });
      const before = (await queued(GROUP)).length;
      expect((await deliver(say(stranger, groupChat, "hello"))).outcome).toBe("unlinked_sender");
      await deliver(say(stranger, groupChat, "again"));
      const after = await queued(GROUP);
      expect(after).toHaveLength(before + 1);
      expect(after.at(-1)!.text).toContain("Telegram не привязан");
      await deliver(say(stranger, groupChat, "next day"), new Date("2026-12-15T08:00:00Z"));
      expect(await queued(GROUP)).toHaveLength(before + 2);
    });
  });

  describe("linking", () => {
    const techTg = person(101, { username: "ion_tech" });

    it("links an account with a fresh code and refuses a used one", async () => {
      expect(await getMyTelegramLink(db, tech)).toBeNull();
      const { code, expiresAt, deepLink } = await createLinkCode(db, tech, {
        now: () => now,
        botUsername: "lift_md_bot",
      });
      expect(deepLink).toBe(`https://t.me/lift_md_bot?start=${code}`);
      expect(new Date(expiresAt).getTime() - now.getTime()).toBe(10 * 60_000);
      expect((await deliver(say(techTg, privateChat(101), `/start ${code}`))).outcome).toBe(
        "linked",
      );
      expect(await getMyTelegramLink(db, tech)).toMatchObject({ tgUsername: "ion_tech" });
      expect((await queued(101)).at(-1)!.text).toContain("Test ");
      expect((await deliver(say(person(102), privateChat(102), `/start ${code}`))).outcome).toBe(
        "link_invalid",
      );
      // The linked account repeating its used code hears it is already linked.
      expect((await deliver(say(techTg, privateChat(101), `/start ${code}`))).outcome).toBe(
        "link_invalid",
      );
      expect((await queued(101)).at(-1)!.text).toMatch(/deja legat de Test /);
      expect((await queued(102)).at(-1)!.text).toMatch(/greșit sau a expirat/);
      expect(await audits("telegram.link.create")).toBe(1);
      // Only the hash is stored.
      const { rows } = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM telegram.link_code WHERE code_hash = ${code}`);
      expect(rows[0]!.n).toBe(0);
    });

    it("refuses an expired code and keeps only the newest code live", async () => {
      const first = await createLinkCode(db, installer, { now: () => now });
      const second = await createLinkCode(db, installer, { now: () => now });
      expect(
        (await deliver(say(person(201), privateChat(201), `/start ${first.code}`))).outcome,
      ).toBe("link_invalid");
      const late = new Date(now.getTime() + 11 * 60_000);
      expect(
        (await deliver(say(person(201), privateChat(201), `/start ${second.code}`), late)).outcome,
      ).toBe("link_invalid");
    });

    it("refuses an account already linked to someone else", async () => {
      const { code } = await createLinkCode(db, installer, { now: () => now });
      expect((await deliver(say(techTg, privateChat(101), `/start ${code}`))).outcome).toBe(
        "link_taken",
      );
      expect(await getMyTelegramLink(db, installer)).toBeNull();
    });

    it("moves a user's link to a new account", async () => {
      const { code } = await createLinkCode(db, installer, { now: () => now });
      await deliver(say(person(301), privateChat(301), `/start ${code}`));
      const next = await createLinkCode(db, installer, { now: () => now });
      expect(
        (await deliver(say(person(302), privateChat(302), `/start ${next.code}`))).outcome,
      ).toBe("linked");
      expect(await getMyTelegramLink(db, installer)).toMatchObject({ tgName: "Person302" });
    });

    it("answers /help from a linked user and records the groups they write in", async () => {
      expect((await deliver(say(techTg, groupChat, "/help"))).outcome).toBe("help");
      expect((await deliver(say(techTg, groupChat, "door noise at block 3"))).outcome).toBe(
        "accepted",
      );
      const users = await listTelegramUsers(db, admin);
      expect(users.find((u) => u.userId === tech.userId)).toMatchObject({
        teams: ["maintenance"],
        groups: ["Mentenanță"],
      });
      expect(users.find((u) => u.userId === installer.userId)!.teams).toEqual(["installation"]);
      await expect(listTelegramUsers(db, tech)).rejects.toBeInstanceOf(Forbidden);
      const linked = await listLinkedTelegram(db, admin);
      expect(linked.find((l) => l.userId === installer.userId)).toMatchObject({
        tgName: "Person302",
      });
      await expect(listLinkedTelegram(db, tech)).rejects.toBeInstanceOf(Forbidden);
    });

    it("treats the next message as a stranger's once unlinked", async () => {
      expect(await unlinkMyTelegram(db, tech, { now: () => now })).toBe(true);
      expect(await getMyTelegramLink(db, tech)).toBeNull();
      expect((await listLinkedTelegram(db, admin)).map((l) => l.userId)).not.toContain(tech.userId);
      expect((await queued(101)).at(-1)!.text).toContain("lift.md");
      expect((await deliver(say(techTg, privateChat(101), "hi"))).outcome).toBe("unlinked_sender");
    });

    it("lets an admin unlink someone, and 404s when nothing is linked", async () => {
      await expect(
        unlinkTelegramUser(db, tech, { userId: installer.userId }),
      ).rejects.toBeInstanceOf(Forbidden);
      await unlinkTelegramUser(db, admin, { userId: installer.userId }, { now: () => now });
      expect(await getMyTelegramLink(db, installer)).toBeNull();
      await expect(
        unlinkTelegramUser(db, admin, { userId: installer.userId }),
      ).rejects.toBeInstanceOf(NotFound);
      expect(await audits("telegram.link.remove")).toBe(2);
    });
  });

  it("sends each queued message once, retries transient errors, gives up on refusals", async () => {
    const telegram = createFakeTelegram();
    const [first, second] = await queued(GROUP);
    telegram.failNextSend("transient");
    await expect(
      sendOutbound(db, { gateway: telegram }, { outboundId: first!.id }),
    ).rejects.toThrow();
    expect(await sendOutbound(db, { gateway: telegram }, { outboundId: first!.id })).toEqual({
      outcome: "sent",
    });
    expect(await sendOutbound(db, { gateway: telegram }, { outboundId: first!.id })).toEqual({
      outcome: "done",
    });
    expect(telegram.sent).toHaveLength(1);
    telegram.failNextSend("permanent");
    expect(await sendOutbound(db, { gateway: telegram }, { outboundId: second!.id })).toEqual({
      outcome: "failed",
    });
    expect(await sendOutbound(db, { gateway: telegram }, { outboundId: second!.id })).toEqual({
      outcome: "done",
    });
  });

  it("blocks a group: its messages are no longer kept", async () => {
    const [group] = await listTelegramGroups(db, admin);
    await blockTelegramGroup(db, admin, { chatId: group!.id });
    expect((await deliver(say(person(9), groupChat, "x"))).outcome).toBe("chat_not_approved");
    expect(await audits("telegram.chat.block")).toBe(1);
  });

  it("clears payloads 30 days after processing and keeps the dedup row", async () => {
    expect(await sweepTelegramInbox(db, new Date(now.getTime() + 29 * 86_400_000))).toBe(0);
    expect(await sweepTelegramInbox(db, new Date(now.getTime() + 31 * 86_400_000))).toBeGreaterThan(
      0,
    );
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM telegram.inbound_update WHERE payload IS NULL`);
    expect(rows[0]!.n).toBeGreaterThan(0);
  });

  describe("review findings", () => {
    const other = { id: -100_900_900, type: "group", title: "Old group" };

    it("drops the payload of updates it does not keep", async () => {
      await deliver(say(person(11), { id: -55, type: "group", title: "Strangers" }, "secret"));
      const { rows } = await db.execute<{ payload: unknown; outcome: string }>(sql`
        SELECT payload, outcome FROM telegram.inbound_update ORDER BY update_id DESC LIMIT 1`);
      expect(rows[0]).toEqual({ payload: null, outcome: "chat_not_approved" });
    });

    it("answers an unlinked private sender and never links from a group", async () => {
      expect((await deliver(say(person(12), privateChat(12), "hello"))).outcome).toBe(
        "unlinked_sender",
      );
      const { code } = await createLinkCode(db, tech, { now: () => now });
      await approveTelegramGroup(
        db,
        admin,
        {
          chatId: (await listTelegramGroups(db, admin)).find((g) => g.title === "Mentenanță")!.id,
          context: "maintenance",
        },
        { now: () => new Date(now.getTime() + 1) },
      );
      expect((await deliver(say(person(13), groupChat, `/start ${code}`))).outcome).toBe(
        "unlinked_sender",
      );
      expect(await getMyTelegramLink(db, tech)).toBeNull();
    });

    it("tells the old account when a user links a new one", async () => {
      const first = await createLinkCode(db, tech, { now: () => now });
      await deliver(say(person(401), privateChat(401), `/start ${first.code}`));
      const next = await createLinkCode(db, tech, { now: () => now });
      await deliver(say(person(402), privateChat(402), `/start ${next.code}`));
      expect((await queued(401)).at(-1)!.text).toContain("lift.md");
    });

    it("limits link codes to five in ten minutes", async () => {
      const someone = actor(await createUser(db, { role: "technician" }), "technician", [
        "identity.self.manage",
      ]);
      for (let i = 0; i < 5; i++) await createLinkCode(db, someone, { now: () => now });
      await expect(createLinkCode(db, someone, { now: () => now })).rejects.toBeInstanceOf(
        RateLimited,
      );
      await createLinkCode(db, someone, { now: () => new Date(now.getTime() + 11 * 60_000) });
    });

    it("ignores a deactivated user's link and refuses their codes", async () => {
      const leaver = actor(await createUser(db, { role: "technician" }), "technician", [
        "identity.self.manage",
      ]);
      const { code } = await createLinkCode(db, leaver, { now: () => now });
      await deliver(say(person(501), privateChat(501), `/start ${code}`));
      const late = await createLinkCode(db, leaver, { now: () => now });
      await db.execute(
        sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${leaver.userId}`,
      );
      expect((await deliver(say(person(501), privateChat(501), "/help"))).outcome).toBe(
        "unlinked_sender",
      );
      expect(
        (await deliver(say(person(502), privateChat(502), `/start ${late.code}`))).outcome,
      ).toBe("link_invalid");
    });

    it("moves an approved group's decision when it becomes a supergroup", async () => {
      await deliver({
        my_chat_member: { chat: other, from: person(1), new_chat_member: { status: "member" } },
      });
      const row = (await listTelegramGroups(db, admin)).find((g) => g.title === "Old group")!;
      await approveTelegramGroup(db, admin, { chatId: row.id, context: "installation" });
      const moved = -100_900_901;
      expect(
        (
          await deliver({
            message: { message_id: ++messageId, date: 1, chat: other, migrate_to_chat_id: moved },
          })
        ).outcome,
      ).toBe("group_migrated");
      await deliver({
        message: {
          message_id: ++messageId,
          date: 1,
          chat: { id: moved, type: "supergroup", title: "Old group" },
          migrate_from_chat_id: other.id,
        },
      });
      const after = (await listTelegramGroups(db, admin)).filter((g) => g.title === "Old group");
      expect(after).toEqual([
        expect.objectContaining({
          id: row.id,
          kind: "supergroup",
          status: "approved",
          context: "installation",
        }),
      ]);
      expect(
        (await deliver(say(person(9), { id: moved, type: "supergroup", title: "Old group" }, "x")))
          .outcome,
      ).toBe("unlinked_sender");
    });
  });
});
