import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeTelegram } from "../../src/integrations/telegram/fake";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import { listLinkedTasks, listTasks } from "../../src/modules/tasks";
import {
  approveTelegramGroup,
  createLinkCode,
  handleWebhook,
  listTelegramGroups,
  processUpdate,
  sendOutbound,
} from "../../src/modules/telegram";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Tasks from @mentions (Max 2026-12-14, ADR-076): a linked sender who
 * mentions a linked colleague in an approved group gives them a CRM task;
 * the colleague hears of it on the bell and privately, with a Done button.
 */
const SECRET = "s".repeat(40);
const MAINT = -100_900;

describeWithDb("telegram @mention tasks", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let ionUser: UserActor;
  let vasileUser: UserActor;
  let petruUser: UserActor;
  let liftId: string;
  let liftCode: string;
  const fake = createFakeTelegram();
  let updateId = 9_000;
  let messageId = 1;
  let callbackId = 1;
  const t0 = new Date("2026-12-14T08:00:00Z");
  const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

  const ion = {
    id: 801,
    is_bot: false,
    first_name: "Ion",
    username: "Ion_Tehnic",
    language_code: "ro",
  };
  const vasile = {
    id: 802,
    is_bot: false,
    first_name: "Vasile",
    username: "vasile_m",
    language_code: "ru",
  };
  const petru = {
    id: 803,
    is_bot: false,
    first_name: "Petru",
    username: "petru_p",
    language_code: "ro",
  };
  const stranger = { id: 899, is_bot: false, first_name: "Stranger", username: "stranger_x" };
  const maint = { id: MAINT, type: "supergroup", title: "Deservire" };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });

  const post = (body: unknown) =>
    handleWebhook(
      new Request("http://localhost/api/v1/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
        body: JSON.stringify(body),
      }),
      { db: () => db, secret: SECRET },
    );

  async function deliver(update: Record<string, unknown>, when: Date) {
    const id = ++updateId;
    expect((await post({ update_id: id, ...update })).status).toBe(200);
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'telegram.update.received.v1' AND aggregate_id = ${String(id)}`);
    const result = await processUpdate(
      db,
      { now: () => when },
      { updateId: id, eventId: rows[0]!.event_id },
    );
    return result.outcome;
  }

  /** A text message with Telegram's entities for each "@name" in it. */
  function mentionMessage(from: object, chat: object, text: string, when: Date) {
    const entities = [...text.matchAll(/@[A-Za-z0-9_]{5,32}/g)].map((m) => ({
      type: "mention",
      offset: m.index,
      length: m[0].length,
    }));
    return {
      message: {
        message_id: ++messageId,
        date: Math.floor(when.getTime() / 1000),
        chat,
        from,
        text,
        entities,
      },
    };
  }

  function press(from: object, chatId: number, data: string, when: Date) {
    return deliver(
      {
        callback_query: {
          id: `cb${++callbackId}`,
          from,
          data,
          message: {
            message_id: 1,
            chat: { id: chatId, type: chatId < 0 ? "supergroup" : "private" },
          },
        },
      },
      when,
    );
  }

  async function flush(when: Date) {
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM telegram.outbound WHERE sent_at IS NULL AND failed_at IS NULL
       ORDER BY created_at, id`);
    for (const r of rows) {
      await sendOutbound(db, { gateway: fake, now: () => when }, { outboundId: r.id });
    }
  }

  async function link(user: UserActor, tg: { id: number }) {
    const { code } = await createLinkCode(db, user, { now: () => t0 });
    expect(
      await deliver(
        {
          message: {
            message_id: ++messageId,
            date: Math.floor(t0.getTime() / 1000),
            chat: { id: tg.id, type: "private" },
            from: tg,
            text: `/start ${code}`,
          },
        },
        t0,
      ),
    ).toBe("linked");
  }

  type TaskRowView = {
    id: string;
    title: string;
    status: string;
    elevator_id: string | null;
    source: string;
    created_by: string;
    description: string | null;
    [key: string]: unknown;
  };
  const tasksOf = async (assigneeId: string) =>
    (
      await db.execute<TaskRowView>(
        sql`SELECT * FROM tasks.task WHERE assignee_id = ${assigneeId} ORDER BY created_at, id`,
      )
    ).rows;
  const lastTo = (chatId: number) => fake.sent.filter((m) => m.chatId === chatId).at(-1)!;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    const tech = async () =>
      actor(await createUser(db, { role: "technician" }), "technician", [
        "identity.self.manage",
        "tasks.work",
      ]);
    ionUser = await tech();
    vasileUser = await tech();
    petruUser = await tech();
    const { id: clientId } = await createClient(db, admin, {
      legalName: "Asociația Ismail",
      legalAddress: "str. Ismail 15, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 15",
    });
    liftId = (await createElevator(db, admin, { buildingId })).id;
    const { rows } = await db.execute<{ internal_code: string }>(
      sql`SELECT internal_code FROM register.elevator WHERE id = ${liftId}`,
    );
    liftCode = rows[0]!.internal_code;
    await link(ionUser, ion);
    await link(vasileUser, vasile);
    await link(petruUser, petru);
    await deliver(
      { my_chat_member: { chat: maint, from: ion, new_chat_member: { status: "member" } } },
      t0,
    );
    const group = (await listTelegramGroups(db, admin)).find((g) => g.title === maint.title)!;
    await approveTelegramGroup(db, admin, { chatId: group.id, context: "maintenance" });
    await flush(t0);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("gives the mentioned colleague a task about the named lift, once per message", async () => {
    const text = `@vasile_m schimbați contactorul ${liftCode}`;
    const update = mentionMessage(ion, maint, text, at(10));
    expect(await deliver(update, at(10))).toBe("accepted");
    // The same message again (a replayed update) gives no second task.
    await deliver(update, at(10));
    await flush(at(10));

    const tasks = await tasksOf(vasileUser.userId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      title: `schimbați contactorul ${liftCode}`,
      description: text,
      status: "open",
      source: "telegram",
      elevator_id: liftId,
      created_by: ionUser.userId,
    });
    const { rows: audit } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log
       WHERE action = 'tasks.task.create' AND entity_id = ${tasks[0]!.id}`);
    expect(audit[0]!.n).toBe(1);
    const { rows: bell } = await db.execute<{ template: string }>(sql`
      SELECT template FROM notifications.notification WHERE user_id = ${vasileUser.userId}`);
    expect(bell.map((b) => b.template)).toEqual(["tasks.task.assigned"]);

    // The group hears once; Vasile gets the task privately, in Russian, with a Done button.
    const replies = fake.sent.filter((m) => m.chatId === MAINT && m.text.startsWith("📝"));
    expect(replies).toHaveLength(1);
    expect(replies[0]!.text).toContain("Sarcină creată");
    const dm = lastTo(vasile.id);
    expect(dm.text).toContain("Новая задача");
    expect(dm.keyboard![0]![0]).toEqual({ text: "✅ Готово", data: `tk:${tasks[0]!.id}` });
    const asked = fake.sent.some(
      (m) =>
        m.chatId === MAINT && m.keyboard?.some((row) => row.some((b) => b.data.startsWith("t:"))),
    );
    expect(asked).toBe(false);
  });

  it("closes the task from the Done button and tells the giver", async () => {
    const [task] = await tasksOf(vasileUser.userId);
    // Someone else's press closes nothing.
    expect(await press(petru, petru.id, `tk:${task!.id}`, at(20))).toBe("button_refused");
    expect((await tasksOf(vasileUser.userId))[0]!.status).toBe("open");
    // The button works only in the private chat, where the task's words were sent.
    expect(await press(vasile, MAINT, `tk:${task!.id}`, at(20))).toBe("button_refused");
    expect((await tasksOf(vasileUser.userId))[0]!.status).toBe("open");

    expect(await press(vasile, vasile.id, `tk:${task!.id}`, at(21))).toBe("task_done");
    await flush(at(21));
    expect((await tasksOf(vasileUser.userId))[0]!.status).toBe("done");
    expect(lastTo(vasile.id).text).toContain("Задача закрыта");
    const { rows: bell } = await db.execute<{ template: string }>(sql`
      SELECT template FROM notifications.notification WHERE user_id = ${ionUser.userId}`);
    expect(bell.map((b) => b.template)).toContain("tasks.task.done");

    // A second press says it is already closed.
    expect(await press(vasile, vasile.id, `tk:${task!.id}`, at(22))).toBe("task_done");
    await flush(at(22));
    expect(lastTo(vasile.id).text).toContain("уже закрыта");
  });

  it("asks nothing about a task without a lift, and gives one task to each person", async () => {
    const before = fake.sent.length;
    const text = "@vasile_m @petru_p sunați administratorul blocului";
    await deliver(mentionMessage(ion, maint, text, at(30)), at(30));
    await flush(at(30));
    expect(await tasksOf(petruUser.userId)).toHaveLength(1);
    const vasileTasks = await tasksOf(vasileUser.userId);
    expect(vasileTasks).toHaveLength(2);
    expect(vasileTasks[1]).toMatchObject({
      title: "sunați administratorul blocului",
      elevator_id: null,
    });
    const toGroup = fake.sent.slice(before).filter((m) => m.chatId === MAINT);
    expect(toGroup).toHaveLength(1);
    expect(toGroup[0]!.keyboard).toBeUndefined();
  });

  it("creates nothing for unlinked people, unlinked senders, the bot, oneself or private chats", async () => {
    const count = async () =>
      (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM tasks.task`)).rows[0]!.n;
    const start = await count();

    await deliver(
      mentionMessage(ion, maint, "@stranger_x verificați ușa de la etajul 3", at(40)),
      at(40),
    );
    await deliver(
      mentionMessage(ion, maint, "@stranger_x și ușa de la etajul 4, vă rog", at(41)),
      at(41),
    );
    await flush(at(41));
    const hints = fake.sent.filter((m) => m.chatId === MAINT && m.text.includes("@stranger_x"));
    expect(hints).toHaveLength(1);
    expect(hints[0]!.text).toContain("nu e conectat");

    expect(
      await deliver(
        mentionMessage(stranger, maint, "@vasile_m verificați ușa vă rog", at(42)),
        at(42),
      ),
    ).toBe("unlinked_sender");
    await deliver(
      mentionMessage(ion, maint, "@liftmd_service_bot @Ion_Tehnic notă pentru mine", at(43)),
      at(43),
    );
    await deliver(
      mentionMessage(ion, { id: ion.id, type: "private" }, "@vasile_m verificați ușa", at(44)),
      at(44),
    );
    expect(await count()).toBe(start);
  });

  it("shows a task to its giver and taker only; Global Admin sees everyone's", async () => {
    const given = await listTasks(db, ionUser, { side: "given", status: "all" });
    expect(given).toHaveLength(3);
    expect(await listTasks(db, vasileUser, { side: "mine", status: "all" })).toHaveLength(2);
    const petruOwn = await listTasks(db, petruUser, { side: "mine", status: "all" });
    expect(petruOwn).toHaveLength(1);
    const vasileIds = new Set((await tasksOf(vasileUser.userId)).map((t) => t.id));
    expect(petruOwn.some((t) => vasileIds.has(t.id))).toBe(false);
    await expect(listTasks(db, petruUser, { side: "all", status: "all" })).rejects.toThrow();
    expect(await listTasks(db, admin, { side: "all", status: "all" })).toHaveLength(3);
    // The lift's only task is done, so its card shows no open task.
    expect(await listLinkedTasks(db, admin, { elevatorId: liftId })).toHaveLength(0);
  });

  it("lists general tasks in /mytasks", async () => {
    await deliver(
      {
        message: {
          message_id: ++messageId,
          date: Math.floor(at(50).getTime() / 1000),
          chat: { id: petru.id, type: "private" },
          from: petru,
          text: "/mytasks",
        },
      },
      at(50),
    );
    await flush(at(50));
    expect(lastTo(petru.id).text).toContain("sunați administratorul blocului");
  });
});
