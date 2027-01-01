import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { ClaudeError } from "../../src/integrations/anthropic/structurer";
import { createFakeTalker } from "../../src/integrations/anthropic/talk-fake";
import { VoiceEngineError } from "../../src/integrations/elevenlabs/voice-engine";
import { createFakeVoice } from "../../src/integrations/elevenlabs/voice-engine-fake";
import { getSecretaryUse, saveAssistantBudget } from "../../src/modules/assistant";
import { syncCatalog } from "../../src/modules/identity";
import { createClient } from "../../src/modules/register";
import {
  answerCall,
  type AnswerFacts,
  answerTurn,
  CALL_UNANSWERED,
  checkLine,
  connectCall,
  finishCall,
  getMyCall,
  getMyFormat,
  getSecretaryOverview,
  hangUp,
  joinCall,
  requestCall,
  type Said,
  saveMyFormat,
  savePersonFormat,
  saveSecretarySettings,
  secretaryWorker,
  sweepSecretary,
} from "../../src/modules/secretary";
import { CALLS_PER_DAY } from "../../src/modules/secretary/engine/limits";
import { REMINDER } from "../../src/modules/secretary/engine/persona";
import { fillersFor } from "../../src/modules/secretary/engine/waiting";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { addOverride } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";
import { signedIn } from "./secretary-world";

/*
 * A call to the secretary (ADR-123) with a fake voice and a fake model: the
 * line is given once, each question runs with the caller's rights of that
 * moment, the budget is never passed, and nothing said is kept.
 */
describeWithDb("secretary", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: Awaited<ReturnType<typeof signedIn>>;
  let other: typeof admin;
  let voice: ReturnType<typeof createFakeVoice>;
  let model: ReturnType<typeof createFakeTalker>;
  const worker = secretaryWorker();
  const voiceUrl = "wss://voice.test/call";
  const locale = "ru" as const;

  const one = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
    (await db.execute<T>(query)).rows[0]!;
  const spent = async () =>
    Number(
      (
        await one<{ n: string }>(
          sql`SELECT coalesce(sum(coalesce(cost_micro_usd, reserved_micro_usd)), 0) AS n FROM assistant.paid_call`,
        )
      ).n,
    );
  const connect = (callId: string, over = {}) =>
    connectCall(db, worker, { payload: { callId } }, { provider: voice, voiceUrl, ...over });
  const greetingOf = async (id: string) =>
    (await one<{ greeting: string }>(sql`SELECT greeting FROM secretary.call WHERE id = ${id}`))
      .greeting;
  /** A call that has been picked up. */
  const live = async (who = admin) => {
    const { id } = await requestCall(db, who, { locale });
    expect(await connect(id)).toBe("ready");
    const row = await one<{ conversation_id: string; engine_id: string }>(
      sql`SELECT conversation_id, engine_id FROM secretary.call WHERE id = ${id}`,
    );
    const line = { conversationId: row.conversation_id, engineId: row.engine_id };
    return { id, line, talk: (await answerCall(db, worker, line))! };
  };
  const ask = async (
    talk: Awaited<ReturnType<typeof live>>["talk"],
    text: string,
    over: { signal?: AbortSignal; before?: Said[]; fillerMs?: number[] } = {},
  ) => {
    const said: string[] = [];
    const errors: unknown[] = [];
    const facts: AnswerFacts[] = [];
    const outcome = await answerTurn(
      db,
      worker,
      talk,
      [...(over.before ?? []), { role: "user", content: text }],
      {
        model,
        signal: over.signal ?? new AbortController().signal,
        say: (t) => said.push(t),
        onError: (e) => errors.push(e),
        onAnswer: (f) => facts.push(f),
        fillerMs: over.fillerMs,
      },
    );
    return { outcome, said: said.join(""), errors, facts };
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 8 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = await signedIn(db);
    other = await signedIn(db);
    await createClient(db, admin, {
      legalName: "Vila Verde SRL",
      legalAddress: "str. Demo 1, Chișinău",
      idno: "1003600012346",
      documentLocale: "ro",
    });
  });
  beforeEach(async () => {
    voice = createFakeVoice();
    model = createFakeTalker();
    for (const table of ["call", "engine", "person", "unanswered"]) {
      await db.execute(sql`DELETE FROM ${sql.raw(`secretary.${table}`)}`);
    }
    await db.execute(sql`DELETE FROM assistant.paid_call`);
    await db.execute(sql`DELETE FROM assistant.budget_notice`);
    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 5000`);
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("gives the caller a line once, with a greeting by name", async () => {
    const asked = await requestCall(db, admin, { locale });
    expect(asked).toMatchObject({ status: "requested", secretary: "Вира Майновна", locale });
    await expect(joinCall(db, admin, { callId: asked.id })).rejects.toBeInstanceOf(Conflict);
    expect(await connect(asked.id)).toBe("ready");
    expect(await connect(asked.id)).toBe("skipped");
    expect(await getMyCall(db, admin, { callId: asked.id })).toMatchObject({ status: "ready" });
    await expect(getMyCall(db, other, { callId: asked.id })).rejects.toBeInstanceOf(NotFound);
    await expect(joinCall(db, other, { callId: asked.id })).rejects.toBeInstanceOf(NotFound);
    const joined = await joinCall(db, admin, { callId: asked.id });
    expect(joined.token).toBe("token_1");
    expect(joined.greeting).toMatch(/^Алло.*Ion/);
    await expect(joinCall(db, admin, { callId: asked.id })).rejects.toBeInstanceOf(Conflict);
  });

  it("answers with the caller's data, records what it opened and keeps no words", async () => {
    const { id, talk } = await live();
    model.next(
      { calls: [{ name: "find_client", input: { name: "вила верде" } }] },
      { calls: [{ name: "client_card", input: { client: "client-1" } }] },
      { text: ["Вила Верде ", "у нас с тестового дня."] },
    );
    const before = [{ role: "agent" as const, content: "Алло, Ion!" }];
    const turn = await ask(talk, "Есть у нас такая тестовая-фраза?", { before });
    expect(turn).toMatchObject({ outcome: "answered", errors: [] });
    expect(turn.said).toContain("Вила Верде у нас");
    // The provider's greeting is dropped: the model's conversation starts with the caller.
    expect(model.requests[0]!.messages).toEqual([
      { role: "user", content: "Есть у нас такая тестовая-фраза?" },
      { role: "system", content: REMINDER.ru },
    ]);
    // The language is the last thing she reads, also after the tools' English; earlier copies stay.
    const roles = (model.requests[2]!.messages as { role: string }[]).map((m) => m.role);
    expect(roles.join(" ")).toBe("user system assistant user system assistant user system");
    expect(turn.facts).toEqual([
      { firstWordMs: expect.any(Number), steps: 3, otherLanguage: false },
    ]);
    expect(JSON.stringify(model.requests[2]!.messages)).toContain("Vila Verde");
    expect(JSON.stringify(model.requests)).not.toContain("1003600012346");
    const view = await getMyCall(db, admin, { callId: id });
    expect(view.links).toMatchObject([{ kind: "client", label: "Vila Verde SRL" }]);

    model.next({ text: ["Да."] });
    await ask(talk, "А он платит?");
    expect(JSON.stringify(model.requests[3]!.messages)).toContain("client-1 = Vila Verde");

    const { dump } = await one<{ dump: string }>(sql`SELECT concat(
      (SELECT json_agg(c) FROM secretary.call c), (SELECT json_agg(l) FROM secretary.lookup l),
      (SELECT json_agg(a) FROM audit.audit_log a WHERE entity_type LIKE 'secretary%'),
      (SELECT json_agg(o) FROM platform.outbox o WHERE aggregate_type = 'secretary_call')) AS dump`);
    expect(dump).toContain("find_client");
    expect(dump).not.toMatch(/тестов/);
  });

  it("checks the caller's rights again at every question", async () => {
    const accountant = await signedIn(db, "global_admin");
    const { talk } = await live(accountant);
    await db.execute(
      sql`UPDATE identity."user" SET role_code = 'technician' WHERE id = ${accountant.userId}`,
    );
    await addOverride(db, {
      userId: accountant.userId,
      permission: "secretary.call",
      effect: "grant",
      createdBy: admin.userId,
    });
    model.next({ calls: [{ name: "debtors", input: {} }] }, { text: ["Этот раздел вам закрыт."] });
    expect((await ask(talk, "Кто нам должен?")).outcome).toBe("answered");
    expect(JSON.stringify(model.requests[1]!.messages)).toContain("no_access");

    await db.execute(sql`DELETE FROM identity.session WHERE id = ${accountant.sessionId}`);
    const last = await ask(talk, "А теперь?");
    expect(last.outcome).toBe("over");
    expect(last.said).toContain("нет доступа");
    expect(model.requests).toHaveLength(2);
  });

  it("stops when the caller speaks over the answer, and counts the most it could cost", async () => {
    const { talk } = await live();
    const stop = new AbortController();
    model.next({ text: ["Сейчас "], hang: true });
    const turn = ask(talk, "Сколько у нас лифтов?", { signal: stop.signal });
    await new Promise((r) => setTimeout(r, 200));
    stop.abort();
    expect(await turn).toMatchObject({ outcome: "stopped", errors: [] });
    const { open } = await one<{ open: number }>(
      sql`SELECT count(*)::int AS open FROM assistant.paid_call WHERE cost_micro_usd IS NULL`,
    );
    // Only the voice of the call itself is still held.
    expect(open).toBe(1);
  });

  it("says one moment when the answer takes long, and says so when it fails", async () => {
    const { talk } = await live();
    const stop = new AbortController();
    model.next({ hang: true });
    const waiting = ask(talk, "Ну как?", { signal: stop.signal, fillerMs: [20, 60_000] });
    await new Promise((r) => setTimeout(r, 300));
    stop.abort();
    expect((await waiting).said).toBe(fillersFor("ru", 1)[0]);
    model.next({ error: new ClaudeError(529, false) });
    const failed = await ask(talk, "Алло?");
    expect(failed.outcome).toBe("failed");
    expect(failed.said).toContain("не получилось");
    model.next({ stop: "refusal" });
    expect((await ask(talk, "Что?")).said).toContain("ответить не могу");
  });

  it("keeps a question it could not answer, without who asked", async () => {
    const { talk } = await live();
    // Her own words are not kept: a letter she has read could have put them there.
    const input = { question: "Чужие слова" };
    model.next({ calls: [{ name: "note_unanswered", input }] }, { text: ["Да."] });
    await ask(talk, "Какая погода у IDNO 1003600012346?");
    const { unanswered } = await getSecretaryOverview(db, admin);
    expect(unanswered).toHaveLength(1);
    expect(unanswered[0]!.question).toContain("погода");
    expect(unanswered[0]!.question).not.toContain("1003600012346");
    expect(unanswered[0]).not.toHaveProperty("userId");
  });

  it("gives back the money held for an answer stopped before it was asked", async () => {
    const { talk } = await live();
    const before = await spent();
    const stop = new AbortController();
    stop.abort();
    expect((await ask(talk, "Алло?", { signal: stop.signal })).outcome).toBe("stopped");
    expect(await spent()).toBe(before);
  });

  it("counts a call whose pass was taken, even if our service never heard of it", async () => {
    const { id } = await requestCall(db, admin, { locale });
    await connect(id);
    await joinCall(db, admin, { callId: id });
    await db.execute(sql`UPDATE secretary.call SET created_at = now() - interval '30 seconds'`);
    await hangUp(db, admin, { callId: id });
    const row = await one(sql`SELECT seconds FROM secretary.call WHERE id = ${id}`);
    expect(Number(row.seconds)).toBeGreaterThanOrEqual(30);
  });

  it("makes a new engine when the provider no longer has ours", async () => {
    await live();
    voice.fail(new VoiceEngineError(404));
    const { id } = await requestCall(db, admin, { locale });
    expect(await connect(id)).toBe("ready");
    // Asked twice for the line: the first answer was "no such engine".
    expect(voice.reads()).toBe(1);
  });

  it("ends a call once and pays for its real length", async () => {
    const { id, line, talk } = await live();
    const held = await spent();
    await db.execute(sql`UPDATE secretary.call SET started_at = now() - interval '61 seconds'`);
    await finishCall(db, worker, { callId: id });
    await hangUp(db, admin, { callId: id });
    expect(await spent()).toBeLessThan(held);
    const row = await one(sql`SELECT status, seconds, token FROM secretary.call`);
    expect(row).toMatchObject({ status: "ended", token: null });
    expect(Number(row.seconds)).toBeGreaterThanOrEqual(61);
    expect(Number(row.seconds)).toBeLessThan(70);
    expect(await answerCall(db, worker, line)).toBeNull();
    expect((await ask(talk, "Алло?")).outcome).toBe("over");
    const audit = await one<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'secretary.call.end' AND entity_id = ${id}`,
    );
    expect(audit.n).toBe(1);
  });

  it("does not start without a provider, a right or money, and says why", async () => {
    const start = async (who = admin) => (await requestCall(db, who, { locale })).id;
    expect(await connect(await start(), { provider: undefined })).toBe("not_configured");
    voice.fail(new VoiceEngineError(401));
    expect(await connect(await start())).toBe("not_configured");
    voice.fail(new VoiceEngineError(500));
    expect(await connect(await start())).toBe("unavailable");
    expect(await spent()).toBe(0);

    const gone = await signedIn(db);
    const id = await start(gone);
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone.userId}`,
    );
    expect(await connect(id)).toBe("no_access");

    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 1`);
    const poor = await start();
    expect(await connect(poor)).toBe("budget");
    expect(await getMyCall(db, admin, { callId: poor })).toMatchObject({
      status: "failed",
      failure: "budget",
    });
  });

  it("says the budget is spent in the middle of a call", async () => {
    const { talk } = await live();
    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 1`);
    const turn = await ask(talk, "Алло?");
    expect(turn.outcome).toBe("budget");
    expect(turn.said).toContain("бюджет");
    expect(model.requests).toHaveLength(0);
  });

  it("replaces an open call and limits calls a day", async () => {
    const first = await requestCall(db, admin, { locale });
    await requestCall(db, admin, { locale });
    expect(await getMyCall(db, admin, { callId: first.id })).toMatchObject({ status: "ended" });
    for (let i = 2; i < CALLS_PER_DAY; i++) await requestCall(db, admin, { locale });
    await expect(requestCall(db, admin, { locale })).rejects.toBeInstanceOf(Conflict);
  });

  it("calls without her first words while the provider refuses them", async () => {
    voice.setGreets(false);
    const errors: unknown[] = [];
    const mute = await requestCall(db, admin, { locale });
    expect(await connect(mute.id, { onError: (e: unknown) => errors.push(e) })).toBe("ready");
    expect(await greetingOf(mute.id)).toBe("");
    expect(errors).toHaveLength(1);
    // The next call sets the engine again and greets as soon as it may.
    voice.setGreets(true);
    const { id } = await live();
    expect(await greetingOf(id)).toMatch(/^Алло/);
    expect(voice.saved.map((s) => s.engineId)).toEqual([null, "seng_ru"]);
  });

  it("asks the provider about a call that never reached the voice service", async () => {
    const events = async (id: string) =>
      Number(
        (
          await one<{ n: string }>(
            sql`SELECT count(*) AS n FROM platform.outbox WHERE event_type = ${CALL_UNANSWERED} AND aggregate_id = ${id}`,
          )
        ).n,
      );
    const cut = await requestCall(db, admin, { locale });
    await connect(cut.id);
    await joinCall(db, admin, { callId: cut.id });
    await hangUp(db, admin, { callId: cut.id });
    await hangUp(db, admin, { callId: cut.id });
    expect(await events(cut.id)).toBe(1);

    voice.reports.push({ status: "in-progress", error: null });
    const waits: number[] = [];
    const wait = async (ms: number) => waits.push(ms);
    const check = (callId: string, over = {}) =>
      checkLine(db, worker, { payload: { callId } }, { provider: voice, wait, ...over });
    expect(await check(cut.id)).toMatchObject({
      callId: cut.id,
      status: "failed",
      error: "1002 quota",
      plan: "free",
      test: "closed 1008 seng_ru",
    });
    expect([voice.asked.length, waits.length]).toEqual([2, 1]);
    expect(await check(cut.id, { provider: undefined })).toBeNull();
    // A key that may not read conversations still gets the test line, and the other way round.
    voice.fail(new VoiceEngineError(401));
    expect(await check(cut.id)).toMatchObject({ status: "unread", test: "closed 1008 seng_ru" });

    // Answered, or never picked up by the browser: nothing to ask about.
    const good = await live();
    await hangUp(db, admin, { callId: good.id });
    const early = await requestCall(db, admin, { locale });
    await connect(early.id);
    await hangUp(db, admin, { callId: early.id });
    expect([await events(good.id), await events(early.id)]).toEqual([0, 0]);
  });

  it("sweeps lost calls and forgets old ones", async () => {
    const lost = await requestCall(db, admin, { locale });
    const later = (ms: number) => ({ now: () => new Date(Date.now() + ms) });
    expect(await sweepSecretary(db, worker)).toEqual({ ended: 0, deleted: 0 });
    expect(await sweepSecretary(db, worker, later(120_000))).toEqual({ ended: 1, deleted: 0 });
    expect(await getMyCall(db, admin, { callId: lost.id })).toMatchObject({
      failure: "unavailable",
    });
    expect(await sweepSecretary(db, worker, later(91 * 86_400_000))).toEqual({
      ended: 0,
      deleted: 1,
    });
  });

  it("uses the settings and the person's own format from the next call", async () => {
    await live();
    await live();
    // Nothing changed for the second call: the engine is not touched.
    expect(voice.saved).toHaveLength(1);
    const { settings } = await getSecretaryOverview(db, admin);
    const next = {
      ...settings,
      ...{ nameRu: "Кнопа", speed: 110, instructions: "Говори проще." },
      voiceModel: "flash" as const,
      ...{ voiceIdRo: "RomanianVoice1", voiceIdRu: "RussianVoice1" },
    };
    await saveSecretarySettings(db, admin, next);
    await expect(saveSecretarySettings(db, admin, next)).rejects.toBeInstanceOf(Conflict);
    const format = {
      userId: admin.userId,
      language: "ro" as const,
      addressRo: "domnule Ion Vasilievici",
      addressRu: null,
      addressEn: null,
      tone: "formal" as const,
      answerLength: null,
      jokes: false,
      instructions: "Начинай с цифр.",
      version: 0,
    };
    const usual = {
      ...format,
      ...{ language: null, addressRo: null, tone: null, jokes: undefined, instructions: "" },
    };
    await savePersonFormat(db, admin, format);
    await savePersonFormat(db, admin, { ...usual, version: 1 });
    expect(
      (await getSecretaryOverview(db, admin)).people.find((p) => p.id === admin.userId)!.format,
    ).toBeNull();
    await savePersonFormat(db, admin, format);
    await expect(savePersonFormat(db, admin, format)).rejects.toBeInstanceOf(Conflict);

    const { id, talk } = await live();
    expect(voice.saved.at(-1)).toMatchObject({
      engineId: null,
      config: { locale: "ro", speed: 1.1, voiceId: "RomanianVoice1", voiceModel: "flash" },
    });
    expect(talk.locale).toBe("ro");
    expect(await greetingOf(id)).toContain("Ion Vasilievici");
    await ask(talk, "Ce mai faci?");
    expect(model.requests[0]!.system).toContain("Говори проще.");
    expect(model.requests[0]!.system).toContain("Do not joke.");
    expect(model.requests[0]!.system).toContain("Начинай с цифр.");
    await saveSecretarySettings(db, admin, { ...settings, version: settings.version + 1 });
  });

  it("sets a format for staff who may not call yet, but not for people who left", async () => {
    const later = await signedIn(db, "accounting", []);
    const format = {
      ...{ userId: later.userId, language: null, addressRo: null, addressRu: "Иван Петрович" },
      ...{ addressEn: null, tone: null, answerLength: null, jokes: null, version: 0 },
    };
    await savePersonFormat(db, admin, format);
    const { people } = await getSecretaryOverview(db, admin);
    expect(people.find((p) => p.id === later.userId)?.format).toMatchObject({
      addressRu: "Иван Петрович",
    });
    await expect(requestCall(db, later, { locale })).rejects.toBeInstanceOf(Forbidden);

    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${later.userId}`,
    );
    const left = await getSecretaryOverview(db, admin);
    expect(left.people.some((p) => p.id === later.userId)).toBe(false);
    await expect(savePersonFormat(db, admin, { ...format, version: 1 })).rejects.toBeInstanceOf(
      NotFound,
    );
  });

  it("lets a person set their own format, which the Global Admin also sees and changes", async () => {
    const clerk = await signedIn(db, "accounting", ["secretary.call"]);
    const nobody = await signedIn(db, "accounting", []);
    const mine = {
      ...{ language: null, addressRo: null, addressRu: "Анна Петровна", addressEn: null },
      ...{ tone: null, answerLength: null, jokes: null, instructions: "Говори медленнее." },
      version: 0,
    };
    expect(await getMyFormat(db, clerk)).toBeNull();
    // Someone else's id in the input changes nothing: the person comes from the session.
    await saveMyFormat(db, clerk, { ...mine, userId: admin.userId } as typeof mine);
    expect(await getMyFormat(db, clerk)).toMatchObject({
      userId: clerk.userId,
      instructions: "Говори медленнее.",
    });
    await expect(saveMyFormat(db, clerk, mine)).rejects.toBeInstanceOf(Conflict);

    const seen = (await getSecretaryOverview(db, admin)).people.find((p) => p.id === clerk.userId);
    expect(seen?.format?.instructions).toBe("Говори медленнее.");
    await savePersonFormat(db, admin, { ...seen!.format!, instructions: "Говори быстрее." });
    expect((await getMyFormat(db, clerk))?.instructions).toBe("Говори быстрее.");
    // The audit log has more readers than her settings: it keeps no words.
    const audit = await one<{ text: string }>(
      sql`SELECT string_agg(a::text, ' ') AS text FROM audit.audit_log a WHERE entity_type = 'secretary_person'`,
    );
    expect(audit.text).toContain("17 characters");
    expect(audit.text).not.toContain("Говори");

    await expect(saveMyFormat(db, nobody, mine)).rejects.toBeInstanceOf(Forbidden);
    await expect(getMyFormat(db, nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(
      savePersonFormat(db, clerk, { ...mine, userId: admin.userId }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("lets only the right people call and only managers set her up", async () => {
    const clerk = await signedIn(db, "accounting", ["secretary.call"]);
    const nobody = await signedIn(db, "accounting", []);
    await expect(requestCall(db, nobody, { locale })).rejects.toBeInstanceOf(Forbidden);
    await expect(getSecretaryOverview(db, clerk)).rejects.toBeInstanceOf(Forbidden);
    await expect(getSecretaryUse(db, clerk)).rejects.toBeInstanceOf(Forbidden);
    const { settings } = await getSecretaryOverview(db, admin);
    await expect(saveSecretarySettings(db, clerk, settings)).rejects.toBeInstanceOf(Forbidden);
    const { version, budgetUsd } = await getSecretaryUse(db, admin);
    await expect(
      saveAssistantBudget(db, clerk, { line: "secretary", monthlyBudgetUsd: budgetUsd, version }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
