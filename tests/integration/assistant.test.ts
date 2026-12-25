import { eq, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeAssistantModel } from "../../src/integrations/anthropic/assistant-fake";
import { createFakeSpeaker } from "../../src/integrations/elevenlabs/speech-fake";
import { SpeechError } from "../../src/integrations/elevenlabs/speech";
import { ClaudeError } from "../../src/integrations/anthropic/structurer";
import {
  answerQuestion,
  askByVoice,
  askQuestion,
  getAssistantGuide,
  getAssistantUse,
  getMyConversation,
  getMyQuestion,
  getMySpeech,
  QUESTIONS_PER_DAY,
  requestSpeech,
  saveAssistantBudget,
  speakAnswer,
  sweepAssistant,
} from "../../src/modules/assistant";
import { deleteAudio } from "../../src/modules/assistant/db/assistant";
import { reservePaidCall } from "../../src/modules/assistant/service/budget";
import { user } from "../../src/modules/identity/db/schema";
import { HELP_ARTICLES } from "../../src/modules/help/articles";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../../src/platform/problem";
import { assistantWorker } from "../../src/worker/handlers/assistant";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * The CRM assistant (ADR-105 step 2) with a fake model: a question gets its
 * answer once, only its author reads it, the budget is never passed, and
 * nothing the model wasn't given comes back.
 */
describeWithDb("assistant", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let other: UserActor;
  let model: ReturnType<typeof createFakeAssistantModel>;
  const locale = "en";
  const article = HELP_ARTICLES.find((a) => a.guides?.length)!;
  const guideId = article.guides![0]!.id;

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "global_admin",
    permissions: new Set(perms),
    requestId: newId(),
  });
  const ask = (text = "How do I confirm a stop?", who = admin, conversationId = newId()) =>
    askQuestion(db, who, { conversationId, text, path: "/servicing/idle-periods", locale });
  const work = (questionId: string) =>
    answerQuestion(db, assistantWorker(newId()), { payload: { questionId } }, { model });
  const rows = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
    (await db.execute<T>(query)).rows;
  /** Queues a good pick and a good answer. */
  const good = (over: Record<string, unknown> = {}) => {
    model.answer({ articleIds: [article.id] });
    model.answer({
      answered: true,
      answer: "Open Stops and press Confirm.",
      guideId: null,
      articleIds: [article.id],
      usedCompanyRule: false,
      ...over,
    });
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), PERMISSION_CODES);
    other = actor(await createUser(db, { role: "global_admin" }), PERMISSION_CODES);
  });
  beforeEach(async () => {
    model = createFakeAssistantModel();
    await db.execute(sql`DELETE FROM assistant.paid_call`);
    await db.execute(sql`DELETE FROM assistant.question`);
    await db.execute(sql`DELETE FROM assistant.budget_notice`);
    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 5000, version = 1`);
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("answers from the help, once, and keeps the words out of audit and events", async () => {
    const asked = await ask();
    expect(asked.state).toBe("pending");
    good({ guideId: "made-up" });
    expect(await work(asked.id)).toBe("answered");
    expect(await work(asked.id)).toBe("skipped");
    expect(model.asked).toHaveLength(2);
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      state: "answered",
      answer: "Open Stops and press Confirm.",
      articles: [{ id: article.id }],
      guide: null,
    });
    const audit = await rows(
      sql`SELECT action, before, after FROM audit.audit_log WHERE entity_id = ${asked.id} ORDER BY occurred_at, id`,
    );
    expect(audit.map((r) => r.action)).toEqual([
      "assistant.question.ask",
      "assistant.question.finish",
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/confirm a stop|press Confirm/);
    expect(
      await rows(sql`SELECT payload FROM platform.outbox WHERE aggregate_id = ${asked.id}`),
    ).toEqual([{ payload: { questionId: asked.id } }]);
  });

  it("offers a real guide, read again with the person's rights on the click", async () => {
    const asked = await ask();
    good({ guideId });
    await work(asked.id);
    const shown = await getMyQuestion(db, admin, { id: asked.id, locale });
    expect(shown.guide?.id).toBe(guideId);
    expect((await getAssistantGuide(admin, { guideId, locale })).steps.length).toBeGreaterThan(0);

    const reader = actor(admin.userId, ["assistant.use", "help.read", ...article.permissions]);
    await expect(getAssistantGuide(reader, { guideId, locale })).rejects.toThrow(NotFound);
    expect((await getMyQuestion(db, reader, { id: asked.id, locale })).guide).toBeNull();
  });

  it("says when the help doesn't cover it, and reads nothing more", async () => {
    const asked = await ask("What's the weather?");
    model.answer({ articleIds: ["not-an-article"] });
    expect(await work(asked.id)).toBe("not_covered");
    expect(model.asked).toHaveLength(1);
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      state: "not_covered",
      answer: null,
    });
  });

  it("gives the model the earlier turns, cleaned of identifiers", async () => {
    const conversationId = newId();
    const first = await ask("Client 1003600012345, how do I confirm?", admin, conversationId);
    good();
    await work(first.id);
    const second = await ask("And then?", admin, conversationId);
    good();
    await work(second.id);
    expect(model.asked[2]!.prompt).toContain("Client [id], how do I confirm?");
    expect(JSON.stringify(model.asked)).not.toContain("1003600012345");
    const mine = await getMyConversation(db, admin, { locale });
    expect(mine.map((q) => q.id)).toEqual([first.id, second.id]);
  });

  it("shows a question to nobody else, another Global Admin included", async () => {
    const asked = await ask();
    await expect(getMyQuestion(db, other, { id: asked.id, locale })).rejects.toThrow(NotFound);
    expect(await getMyConversation(db, other, { locale })).toEqual([]);
    await expect(ask("x", actor(admin.userId, ["help.read"]))).rejects.toThrow(Forbidden);
  });

  it("takes one question at a time and a limited number a day", async () => {
    const asked = await ask();
    await expect(ask()).rejects.toMatchObject({ code: "assistant_busy" });
    await db.execute(
      sql`UPDATE assistant.question SET status = 'failed', failure = 'unavailable', finished_at = now()`,
    );
    await db.execute(sql`
      INSERT INTO assistant.question (id, conversation_id, author_id, locale, body, status, failure, finished_at)
      SELECT gen_random_uuid(), ${asked.conversationId}, ${admin.userId}, 'en', 'x', 'failed', 'unavailable', now()
      FROM generate_series(1, ${QUESTIONS_PER_DAY - 1}::int)`);
    await expect(ask()).rejects.toMatchObject({ code: "assistant_daily_limit" });
    expect((await ask("mine", other)).state).toBe("pending");
  });

  it("frees a person whose question nobody answered", async () => {
    const asked = await ask();
    await db.execute(sql`UPDATE assistant.question SET created_at = now() - interval '6 minutes'`);
    expect((await ask("again")).state).toBe("pending");
    expect((await getMyQuestion(db, admin, { id: asked.id, locale })).failure).toBe("unavailable");
  });

  it("answers nobody who was deactivated", async () => {
    const id = await createUser(db, { role: "global_admin" });
    const asked = await ask("x", actor(id, PERMISSION_CODES));
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${id}`);
    expect(await work(asked.id)).toBe("no_access");
    expect(model.asked).toHaveLength(0);
  });

  it("tries again after an outage, frees a refused call's money and then gives up", async () => {
    const asked = await ask();
    const cost = () =>
      rows(
        sql`SELECT cost_micro_usd::int AS cost FROM assistant.paid_call ORDER BY created_at, id`,
      );
    model.fail(new ClaudeError(529, false));
    await expect(work(asked.id)).rejects.toThrow(ClaudeError);
    expect(await cost()).toEqual([{ cost: 0 }]);
    // A timeout may have been billed: its cost stays unknown and counts in full.
    model.fail(new Error("timeout"));
    await expect(work(asked.id)).rejects.toThrow("timeout");
    expect((await cost())[1]).toEqual({ cost: null });
    model.unusable("max_tokens");
    expect(await work(asked.id)).toBe("unavailable");
    const use = await getAssistantUse(db, admin);
    expect(use.spentMicroUsd).toBeGreaterThan(40_000);
    expect(use.counts).toMatchObject({ asked: 1, failed: 1, people: 1 });
  });

  it("two workers with the same question pay once", async () => {
    const asked = await ask();
    good();
    const done = await Promise.all([work(asked.id), work(asked.id)]);
    expect(done.sort()).toEqual(["answered", "skipped"]);
    expect(await rows(sql`SELECT purpose FROM assistant.paid_call`)).toHaveLength(2);
  });

  it("stops at the monthly budget and tells the Global Admins once", async () => {
    const use = await getAssistantUse(db, admin);
    await saveAssistantBudget(db, admin, { monthlyBudgetUsd: 1, version: use.version });
    await expect(
      saveAssistantBudget(db, admin, { monthlyBudgetUsd: 2, version: use.version }),
    ).rejects.toThrow(Conflict);
    await db.execute(sql`
      INSERT INTO assistant.paid_call (id, user_id, provider, purpose, model, reserved_micro_usd, cost_micro_usd)
      VALUES (gen_random_uuid(), ${admin.userId}, 'anthropic', 'answer', 'claude-sonnet-5-6', 990000, 990000)`);
    for (const text of ["one", "two"]) {
      expect(await work((await ask(text)).id)).toBe("budget");
    }
    expect(model.asked).toHaveLength(0);
    expect(
      await rows(
        sql`SELECT template FROM notifications.notification WHERE user_id = ${other.userId} AND template LIKE 'assistant.%'`,
      ),
    ).toEqual([{ template: "assistant.budget.reached" }]);
  });

  it("never passes the budget with many calls at once", async () => {
    const asked = await ask();
    const call = {
      questionId: asked.id,
      userId: admin.userId,
      provider: "anthropic" as const,
      purpose: "pick" as const,
      model: "claude-sonnet-5-6",
      maxCostMicroUsd: 20_000_000,
    };
    const got = await Promise.all(
      Array.from({ length: 5 }, () =>
        reservePaidCall(db, assistantWorker(newId()), call, new Date()),
      ),
    );
    expect(got.filter(Boolean)).toHaveLength(2);
  });

  it("deletes old questions and keeps what they cost, without them", async () => {
    const asked = await ask();
    good();
    await work(asked.id);
    await db.execute(sql`UPDATE assistant.question SET created_at = now() - interval '91 days'`);
    expect(await sweepAssistant(db, assistantWorker(newId()))).toEqual({
      erased: 0,
      failed: 0,
      deleted: 1,
    });
    expect(await rows(sql`SELECT question_id FROM assistant.paid_call`)).toEqual([
      { question_id: null },
      { question_id: null },
    ]);
  });

  /** The first bytes of a WebM recording, and some more. */
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array<number>(3000).fill(1)]);
  const askAloud = (speak = false, bytes = webm) =>
    askByVoice(
      db,
      admin,
      { conversationId: newId(), path: "/servicing/idle-periods", locale, speak },
      bytes,
    );
  const recordings = (questionId: string) =>
    rows(sql`SELECT kind FROM assistant.audio WHERE question_id = ${questionId}`);
  const ears = (text: string, seconds: number | null = 2) => {
    const heard: string[] = [];
    return {
      heard,
      model: "scribe_v2",
      transcribe: async (audio: { mimeType: string }) => {
        heard.push(audio.mimeType);
        return { text, seconds };
      },
    };
  };
  const workAloud = (questionId: string, transcriber: ReturnType<typeof ears>) =>
    answerQuestion(
      db,
      assistantWorker(newId()),
      { payload: { questionId } },
      { model, transcriber },
    );
  const speak = (questionId: string, speaker?: ReturnType<typeof createFakeSpeaker>) =>
    speakAnswer(db, assistantWorker(newId()), { payload: { questionId } }, { speaker });

  it("hears a spoken question once, erases the recording and answers it", async () => {
    const asked = await askAloud();
    expect(asked).toMatchObject({ state: "pending", spoken: true, text: null });
    const transcriber = ears(" How do I confirm a stop? ");
    // The first answer fails after the transcription: the words are kept, not paid for again.
    model.fail(new ClaudeError(529, false));
    await expect(workAloud(asked.id, transcriber)).rejects.toThrow();
    expect(await recordings(asked.id)).toEqual([]);
    good();
    expect(await workAloud(asked.id, transcriber)).toBe("answered");
    expect(transcriber.heard).toEqual(["audio/webm"]);
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      state: "answered",
      text: "How do I confirm a stop?",
      speech: "none",
    });
    expect(
      await rows(
        sql`SELECT cost_micro_usd::int AS cost FROM assistant.paid_call WHERE purpose = 'hear'`,
      ),
    ).toEqual([{ cost: 112 }]);
  });

  it("says it heard nothing, and refuses what isn't a recording", async () => {
    const asked = await askAloud();
    expect(await workAloud(asked.id, ears("  "))).toBe("not_heard");
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      state: "failed",
      failure: "not_heard",
    });
    expect(await recordings(asked.id)).toEqual([]);
    await expect(askAloud(false, new Uint8Array(100))).rejects.toThrow(ValidationFailed);
  });

  it("reads the answer aloud once, for its author only, and forgets it after a day", async () => {
    const asked = await askAloud(true);
    good();
    await workAloud(asked.id, ears("How?"));
    const speaker = createFakeSpeaker();
    expect(await speak(asked.id, speaker)).toBe("ready");
    expect(await speak(asked.id, speaker)).toBe("skipped");
    expect(speaker.said).toEqual([{ text: "Open Stops and press Confirm.", language: "en" }]);
    expect(await getMySpeech(db, admin, { id: asked.id })).toMatchObject({
      mimeType: "audio/mpeg",
    });
    await expect(getMySpeech(db, other, { id: asked.id })).rejects.toThrow(NotFound);
    await expect(requestSpeech(db, other, { id: asked.id, locale })).rejects.toThrow(NotFound);
    const tomorrow = new Date(Date.now() + 25 * 3_600_000);
    await sweepAssistant(db, assistantWorker(newId()), { now: () => tomorrow });
    await expect(getMySpeech(db, admin, { id: asked.id })).rejects.toThrow(NotFound);
    expect(await requestSpeech(db, admin, { id: asked.id, locale })).toMatchObject({
      speech: "pending",
    });
  });

  it("frees a refused voice call's money and lets the person ask again", async () => {
    const asked = await ask();
    good();
    await work(asked.id);
    await requestSpeech(db, admin, { id: asked.id, locale });
    const speaker = createFakeSpeaker();
    speaker.fail(new SpeechError(401));
    expect(await speak(asked.id, speaker)).toBe("failed");
    expect(
      await rows(
        sql`SELECT cost_micro_usd::int AS cost FROM assistant.paid_call WHERE purpose = 'speak'`,
      ),
    ).toEqual([{ cost: 0 }]);
    await requestSpeech(db, admin, { id: asked.id, locale });
    expect(await speak(asked.id, speaker)).toBe("ready");
  });

  it("stops reading one answer aloud after three paid tries", async () => {
    const asked = await ask();
    good();
    await work(asked.id);
    const speaker = createFakeSpeaker();
    for (const outcome of ["ready", "ready", "ready", "failed"]) {
      await deleteAudio(db, asked.id, "answer");
      // As after a restore: the dump leaves recordings out, so the answer can be read again.
      await sweepAssistant(db, assistantWorker(newId()));
      await requestSpeech(db, admin, { id: asked.id, locale });
      expect(await speak(asked.id, speaker)).toBe(outcome);
    }
    expect(speaker.said).toHaveLength(3);
  });

  it("reads nothing aloud for a person who lost the right meanwhile", async () => {
    const asked = await ask();
    good();
    await work(asked.id);
    await requestSpeech(db, admin, { id: asked.id, locale });
    const deactivate = (at: Date | null) =>
      db.update(user).set({ deactivatedAt: at }).where(eq(user.id, admin.userId));
    await deactivate(new Date());
    const speaker = createFakeSpeaker();
    const outcome = await speak(asked.id, speaker).finally(() => deactivate(null));
    expect(outcome).toBe("failed");
    expect(speaker.said).toEqual([]);
  });

  it("frees a spoken answer whose worker is gone", async () => {
    const asked = await ask();
    good();
    await work(asked.id);
    await requestSpeech(db, admin, { id: asked.id, locale });
    await sweepAssistant(db, assistantWorker(newId()));
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      speech: "pending",
    });
    const later = new Date(Date.now() + 10 * 60_000);
    await sweepAssistant(db, assistantWorker(newId()), { now: () => later });
    expect(await getMyQuestion(db, admin, { id: asked.id, locale })).toMatchObject({
      speech: "failed",
    });
  });

  it("erases the recording of a question nobody transcribed", async () => {
    const asked = await askAloud();
    const later = new Date(Date.now() + 2 * 3_600_000);
    await sweepAssistant(db, assistantWorker(newId()), { now: () => later });
    expect(await recordings(asked.id)).toEqual([]);
  });
});
