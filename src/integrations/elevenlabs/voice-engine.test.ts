import type { AddressInfo } from "node:net";

import { describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";

import { createElevenLabsVoice, VoiceEngineError } from "./voice-engine";

const config = {
  locale: "ru",
  name: "secretary",
  url: "wss://voice.test/call",
  voiceId: "voice1234567",
  voiceModel: "v4" as const,
  speed: 1.05,
  stability: 0.5,
  maxSeconds: 600,
};
const engine = {
  speech_engine_id: "seng_1",
  upstream_auth: { issuer: "https://issuer/ws", keys: [{ kid: "k", kty: "AKP", pub: "AA" }] },
  overrides: { first_message: true },
  name: "ignored",
};
const reply = (body: unknown, status = 200) =>
  vi
    .fn<typeof fetch>()
    .mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const make = (fetch: typeof globalThis.fetch) =>
  createElevenLabsVoice({ apiKey: "test-key", voiceId: "default12345", fetch });

describe("createElevenLabsVoice", () => {
  it("creates an engine that needs a pass and keeps nothing", async () => {
    const fetch = reply(engine);
    expect(await make(fetch).saveEngine(config, null)).toEqual({
      engineId: "seng_1",
      issuer: "https://issuer/ws",
      keys: [{ kid: "k", pub: "AA" }],
      greets: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect([url, init!.method]).toEqual(["https://api.elevenlabs.io/v1/speech-engine", "POST"]);
    expect(JSON.parse(init!.body as string)).toMatchObject({
      speech_engine: { ws_url: "wss://voice.test/call" },
      language: "ru",
      tts: { model_id: "eleven_v4_turbo", voice_id: "voice1234567", speed: 1.05, stability: 0.5 },
      auth: { enable_auth: true },
      privacy: { record_voice: false, retention_days: 0, delete_audio: true },
      conversation: { max_duration_seconds: 600 },
      overrides: { first_message: true },
      // Thinking starts in the pause, but she doesn't cut in.
      turn: { turn_eagerness: "normal", speculative_turn: true },
    });
  });

  it("speaks with Flash when the settings say so", async () => {
    const fetch = reply(engine);
    await make(fetch).saveEngine({ ...config, voiceModel: "flash" }, "seng_1");
    const [, init] = fetch.mock.calls[0]!;
    expect(JSON.parse(init!.body as string).tts.model_id).toBe("eleven_flash_v2_5");
  });

  it("sets the greeting's right again when a new engine comes back without it", async () => {
    const without = { ...engine, overrides: { first_message: false } };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(without))
      .mockResolvedValueOnce(Response.json(engine));
    expect(await make(fetch).saveEngine(config, null)).toMatchObject({ greets: true });
    expect(fetch.mock.calls.map(([url, init]) => [init!.method, url])).toEqual([
      ["POST", "https://api.elevenlabs.io/v1/speech-engine"],
      ["PATCH", "https://api.elevenlabs.io/v1/speech-engine/seng_1"],
    ]);
    // Still refused, or the change fails: the engine works, only without a greeting.
    expect(await make(reply(without)).saveEngine(config, null)).toMatchObject({ greets: false });
    fetch
      .mockResolvedValueOnce(Response.json(without))
      .mockResolvedValueOnce(new Response("{}", { status: 500 }));
    expect(await make(fetch).saveEngine(config, null)).toMatchObject({
      engineId: "seng_1",
      greets: false,
    });
  });

  it("changes a known engine, reads its keys and opens a line", async () => {
    const fetch = reply(engine);
    await make(fetch).saveEngine(config, "seng_1");
    expect(fetch.mock.calls[0]![1]!.method).toBe("PATCH");
    await make(fetch).readEngine("seng_1");
    expect(fetch.mock.calls[1]![0]).toBe("https://api.elevenlabs.io/v1/speech-engine/seng_1");
    const line = reply({ token: "t", conversation_id: "conv_1" });
    expect(await make(line).openLine("seng_1")).toEqual({ token: "t", conversationId: "conv_1" });
    expect(line.mock.calls[0]![0]).toContain("/conversation/token?agent_id=seng_1");
  });

  it("reads why a conversation ended, without what was said", async () => {
    const fetch = reply({
      status: "failed",
      transcript: [{ role: "user", message: "secret words" }],
      metadata: {
        error: { code: 1002, reason: "Quota exceeded" },
        termination_reason: "",
        charging: { tier: "free" },
      },
    });
    expect(await make(fetch).readLine("conv_1")).toEqual({
      over: true,
      status: "failed",
      error: "1002 Quota exceeded",
      ending: null,
      plan: "free",
    });
    expect(fetch.mock.calls[0]![0]).toBe(
      "https://api.elevenlabs.io/v1/convai/conversations/conv_1",
    );
    expect(await make(reply({ status: "processing" })).readLine("conv_1")).toMatchObject({
      over: false,
      error: null,
      plan: null,
    });
  });

  it("says a conversation the provider no longer keeps is gone", async () => {
    expect(await make(reply({}, 404)).readLine("conv_1")).toMatchObject({
      over: true,
      status: "gone",
    });
    await expect(make(reply({}, 500)).readLine("conv_1")).rejects.toBeInstanceOf(VoiceEngineError);
  });

  it("tries the line itself and gives the provider's reason, not the words", async () => {
    const server = new WebSocketServer({ port: 0 });
    const got: unknown[] = [];
    let refuse = true;
    server.on("connection", (ws) => {
      ws.on("message", (raw) => {
        const message = JSON.parse(String(raw)) as { type: string };
        got.push(message.type);
        if (message.type === "pong") return;
        ws.send("not json");
        ws.send(JSON.stringify({ type: "ping", ping_event: { event_id: 7 } }));
        ws.send(JSON.stringify({ type: "agent_response", text: "private words" }));
        if (refuse) ws.close(1008, "Override is not allowed");
      });
    });
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const line = createElevenLabsVoice({
      apiKey: "test-key",
      voiceId: "default12345",
      probeMs: 300,
      fetch: reply({ signed_url: url }),
    });
    expect(await line.tryLine("seng_1")).toBe(
      "closed 1008 Override is not allowed; heard: ping, agent_response",
    );
    refuse = false;
    got.length = 0;
    expect(await line.tryLine("seng_1")).toBe("still open; heard: ping, agent_response");
    expect(got).toEqual(["conversation_initiation_client_data", "pong"]);
    server.close();
    expect(await line.tryLine("seng_1")).toMatch(/^closed 1006 .*heard: nothing$/);
  });

  it("says the status of a refusal without the key, and refuses an engine without keys", async () => {
    const error = await make(reply({ detail: "x" }, 401))
      .openLine("seng_1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VoiceEngineError);
    expect((error as VoiceEngineError).status).toBe(401);
    expect(String(error)).not.toContain("test-key");
    await expect(
      make(reply({ ...engine, upstream_auth: undefined })).readEngine("seng_1"),
    ).rejects.toThrow();
  });
});
