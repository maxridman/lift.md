import { describe, expect, it, vi } from "vitest";

import { createElevenLabsVoice, VoiceEngineError } from "./voice-engine";

const config = {
  locale: "ru",
  name: "secretary",
  url: "wss://voice.test/call",
  voiceId: "voice1234567",
  speed: 1.05,
  stability: 0.5,
  maxSeconds: 600,
};
const engine = {
  speech_engine_id: "seng_1",
  upstream_auth: { issuer: "https://issuer/ws", keys: [{ kid: "k", kty: "AKP", pub: "AA" }] },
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
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect([url, init!.method]).toEqual(["https://api.elevenlabs.io/v1/speech-engine", "POST"]);
    expect(JSON.parse(init!.body as string)).toMatchObject({
      speech_engine: { ws_url: "wss://voice.test/call" },
      language: "ru",
      tts: { voice_id: "voice1234567", speed: 1.05, stability: 0.5 },
      auth: { enable_auth: true },
      privacy: { record_voice: false, retention_days: 0, delete_audio: true },
      conversation: { max_duration_seconds: 600 },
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
