import { connect } from "node:net";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { WebSocket } from "ws";

import { createFakeTalker } from "../../src/integrations/anthropic/talk-fake";
import { signedConnection } from "../../src/integrations/elevenlabs/upstream-auth-fake";
import { createFakeVoice } from "../../src/integrations/elevenlabs/voice-engine-fake";
import { syncCatalog } from "../../src/modules/identity";
import { connectCall, hangUp, requestCall, secretaryWorker } from "../../src/modules/secretary";
import { createLogger } from "../../src/platform/logger";
import { startVoiceGateway, type VoiceGateway } from "../../src/voice/gateway";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";
import { signedIn } from "./secretary-world";

/*
 * The voice service over loopback (ADR-123): only a connection signed for our
 * engine and address gets in, only for a call someone asked for, and a new
 * question stops the old answer.
 */
describeWithDb("Voice gateway", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let gateway: VoiceGateway;
  let caller: Awaited<ReturnType<typeof signedIn>>;
  const publicUrl = "wss://voice.test/call";
  const signer = signedConnection("seng_ru");
  const model = createFakeTalker();
  const provider = {
    ...createFakeVoice(),
    saveEngine: () => Promise.resolve({ ...signer.engine, greets: true }),
    readEngine: () => Promise.resolve({ ...signer.engine, greets: true }),
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 8 });
    db = drizzle(pool);
    await syncCatalog(db);
    caller = await signedIn(db);
    gateway = await startVoiceGateway({
      db,
      port: 0,
      host: "127.0.0.1",
      log: createLogger({ level: "fatal" }),
      model,
      publicUrl,
      times: { helloMs: 400, goodbyeMs: 50, graceMs: 100, pingMs: 200 },
    });
  });
  afterAll(async () => {
    await gateway?.close();
    await pool?.end();
    await database?.drop();
  });

  const callRow = async (id: string) =>
    (
      await db.execute<{ status: string; conversation_id: string }>(
        sql`SELECT status, conversation_id FROM secretary.call WHERE id = ${id}`,
      )
    ).rows[0]!;
  const ring = async () => {
    const { id } = await requestCall(db, caller, { locale: "ru" });
    const job = { payload: { callId: id } };
    const deps = { provider, voiceUrl: publicUrl };
    expect(await connectCall(db, secretaryWorker(), job, deps)).toBe("ready");
    return { id, conversation: (await callRow(id)).conversation_id };
  };
  type Message = { type: string; content: string; event_id: number; is_final: boolean };
  /** The provider's side of one connection. */
  const dial = async (header: string = signer.header(publicUrl), path = "/call") => {
    const ws = new WebSocket(`ws://127.0.0.1:${gateway.port}${path}`, {
      headers: header ? { "x-elevenlabs-speech-engine-signature": header } : {},
    });
    const got: Message[] = [];
    ws.on("message", (data: Buffer) => got.push(JSON.parse(data.toString()) as Message));
    const closed = new Promise<number>((resolve) => ws.on("close", resolve));
    const status = await new Promise<number>((resolve) => {
      ws.on("open", () => resolve(101));
      ws.on("unexpected-response", (_, response) => resolve(response.statusCode ?? 0));
      ws.on("error", () => undefined);
    });
    const send = (message: object) => ws.send(JSON.stringify(message));
    const say = (event_id: number, content: string) =>
      send({ type: "user_transcript", event_id, user_transcript: [{ role: "user", content }] });
    const until = (test: (m: Message) => boolean) =>
      expect.poll(() => got.some(test), { timeout: 3_000 }).toBe(true);
    return { ws, status, closed, send, say, until, got };
  };

  it("lets in only connections signed for us, on the right path", async () => {
    expect((await dial("")).status).toBe(401);
    // No engine is known yet.
    expect((await dial()).status).toBe(401);
    await ring();
    expect((await dial()).status).toBe(101);
    expect((await dial(signer.header("wss://other.test/call"))).status).toBe(401);
    expect((await dial(signedConnection("seng_ru").header(publicUrl))).status).toBe(401);
    expect((await dial(undefined, "/")).status).toBe(404);
    const health = await fetch(`http://127.0.0.1:${gateway.port}/health`);
    expect([health.status, await health.text()]).toEqual([200, "ok"]);
    expect((await fetch(`http://127.0.0.1:${gateway.port}/call`)).status).toBe(404);
  });

  it("drops a refused stranger who never hangs up", async () => {
    const socket = connect({ port: gateway.port, host: "127.0.0.1", allowHalfOpen: true });
    const dropped = new Promise((resolve) => socket.on("close", resolve));
    socket.on("error", () => undefined).resume();
    socket.write("GET /x HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
    await new Promise((resolve) => socket.on("end", resolve));
    // Its half is still open: only writing to a dropped socket shows that it is gone.
    const poke = setInterval(() => socket.write("x"), 50);
    await dropped;
    clearInterval(poke);
  });

  it("closes a connection when the call was hung up in the CRM", async () => {
    const { id, conversation } = await ring();
    const line = await dial();
    line.send({ type: "init", conversation_id: conversation });
    await line.until((m) => m.type === "init_ack");
    await hangUp(db, caller, { callId: id });
    expect(await line.closed).toBe(1000);
  });

  it("closes a connection for a call nobody asked for, or that says nothing", async () => {
    const stranger = await dial();
    stranger.send({ type: "init", conversation_id: "conv_unknown" });
    expect(await stranger.closed).toBe(1008);
    expect(stranger.got).toEqual([]);
    expect(await (await dial()).closed).toBe(1008);
  });

  it("answers in pieces, stops when spoken over, and ends the call with the line", async () => {
    const { id, conversation } = await ring();
    const line = await dial();
    line.send({ type: "init", conversation_id: conversation });
    await line.until((m) => m.type === "init_ack");
    expect((await callRow(id)).status).toBe("live");
    line.send({ type: "something_new" });
    line.ws.send("not json");
    line.send({ type: "ping" });
    await line.until((m) => m.type === "pong");

    model.next({ text: ["Сейчас скажу. "], hang: true }, { text: ["Да, ", "оплатил."] });
    line.say(1, "Кто нам должен?");
    await line.until((m) => m.event_id === 1);
    line.say(2, "Нет, скажи, Вила Верде оплатил?");
    await line.until((m) => m.event_id === 2 && m.is_final);
    const second = line.got.filter((m) => m.event_id === 2);
    expect(second.map((m) => m.content).join("")).toBe("Да, оплатил.");
    expect(line.got.some((m) => m.event_id === 1 && m.is_final)).toBe(false);

    line.ws.close();
    await expect.poll(async () => (await callRow(id)).status).toBe("ended");
  });

  it("answers the longer question when the first came in a pause", async () => {
    const { conversation } = await ring();
    const line = await dial();
    line.send({ type: "init", conversation_id: conversation });
    await line.until((m) => m.type === "init_ack");
    const asked = model.requests.length;
    model.next({ hang: true }, { text: ["Оплатил."] });
    line.say(1, "Вила Верде");
    await expect.poll(() => model.requests.length).toBe(asked + 1);
    // The same words again change nothing; more words under the same number start over.
    line.say(1, "Вила Верде...");
    line.say(1, "Вила Верде оплатил?");
    await line.until((m) => m.event_id === 1 && m.is_final);
    expect(model.requests.length).toBe(asked + 2);
    expect(JSON.stringify(model.requests.at(-1)!.messages)).toContain("оплатил?");
    line.ws.close();
  });

  it("goes on when the provider connects again", async () => {
    const { id, conversation } = await ring();
    const first = await dial();
    first.send({ type: "init", conversation_id: conversation });
    await first.until((m) => m.type === "init_ack");
    const second = await dial();
    second.send({ type: "init", conversation_id: conversation });
    await second.until((m) => m.type === "init_ack");
    await first.closed;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await callRow(id)).status).toBe("live");
    model.next({ text: ["Слушаю."] });
    second.say(1, "Алло?");
    await second.until((m) => m.is_final);
    second.ws.close();
    await expect.poll(async () => (await callRow(id)).status).toBe("ended");
  });

  it("says goodbye and closes when the caller has lost access", async () => {
    const { conversation } = await ring();
    const line = await dial();
    line.send({ type: "init", conversation_id: conversation });
    await line.until((m) => m.type === "init_ack");
    await db.execute(sql`UPDATE identity."user" SET deactivated_at = now()`);
    line.say(1, "Алло?");
    await line.until((m) => m.is_final);
    expect(line.got.map((m) => m.content ?? "").join("")).toContain("нет доступа");
    expect(await line.closed).toBe(1000);
  });
});
