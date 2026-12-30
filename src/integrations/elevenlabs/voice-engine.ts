import { z } from "zod";

/**
 * ElevenLabs Speech Engine adapter for the secretary's `VoiceProvider` port
 * (structural; ADR-123). ElevenLabs hears the caller and speaks; it connects
 * to our voice service for the words. Plain REST with Node fetch, no SDK
 * (ADR-063). The key needs the "ElevenAgents: Write" right. Nothing is kept at
 * the provider: no recording, and the words and audio are deleted after.
 */
export interface VoiceEngineOptions {
  apiKey: string;
  voiceId: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class VoiceEngineError extends Error {
  constructor(readonly status: number) {
    super(`ElevenLabs Speech Engine answered ${status}`);
  }
}

interface Config {
  locale: string;
  name: string;
  url: string;
  voiceId: string;
  speed: number;
  stability: number;
  maxSeconds: number;
}

const engineSchema = z.object({
  speech_engine_id: z.string().min(1).max(200),
  upstream_auth: z.object({
    issuer: z.string().min(1).max(500),
    keys: z
      .array(z.object({ kid: z.string().min(1).max(200), pub: z.string().min(1).max(4000) }))
      .min(1)
      .max(10),
  }),
});
const lineSchema = z.object({
  token: z.string().min(1).max(8000),
  conversation_id: z.string().min(1).max(200),
});

/** Silence before the caller is taken to have left. */
const SILENCE_S = 60;
/** At most this many calls at once: the staff, not the public. */
const AT_ONCE = 5;

const bodyOf = (config: Config, model: string) => ({
  name: config.name,
  speech_engine: { ws_url: config.url },
  tts: {
    model_id: model,
    voice_id: config.voiceId,
    speed: config.speed,
    stability: config.stability,
    // The model writes digits; the voice reads them.
    text_normalisation_type: "elevenlabs",
  },
  // A question may start being answered in a pause; it is stopped if the person goes on.
  turn: { turn_eagerness: "normal", silence_end_call_timeout: SILENCE_S },
  conversation: { max_duration_seconds: config.maxSeconds },
  privacy: {
    record_voice: false,
    retention_days: 0,
    delete_transcript_and_pii: true,
    delete_audio: true,
  },
  call_limits: { agent_concurrency_limit: AT_ONCE, bursting_enabled: false },
  // Only with a pass that our worker asked for.
  auth: { enable_auth: true },
  overrides: { first_message: true },
  language: config.locale,
});

export function createElevenLabsVoice(options: VoiceEngineOptions) {
  const origin = (options.baseUrl ?? "https://api.elevenlabs.io").replace(/\/$/, "");
  const model = options.model ?? "eleven_flash_v2_5";
  const doFetch = options.fetch ?? fetch;

  const call = async (method: "GET" | "POST" | "PATCH", path: string, body?: unknown) => {
    const response = await doFetch(`${origin}${path}`, {
      method,
      headers: {
        "xi-api-key": options.apiKey,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });
    if (!response.ok) throw new VoiceEngineError(response.status);
    return (await response.json()) as unknown;
  };
  const identity = (raw: unknown) => {
    const engine = engineSchema.parse(raw);
    return { engineId: engine.speech_engine_id, ...engine.upstream_auth };
  };
  const engine = (id: string) => `/v1/speech-engine/${encodeURIComponent(id)}`;

  return {
    defaultVoiceId: options.voiceId,
    async saveEngine(config: Config, engineId: string | null) {
      const body = bodyOf(config, model);
      return identity(
        engineId
          ? await call("PATCH", engine(engineId), body)
          : await call("POST", "/v1/speech-engine", body),
      );
    },
    async readEngine(engineId: string) {
      return identity(await call("GET", engine(engineId)));
    },
    async openLine(engineId: string) {
      const query = `agent_id=${encodeURIComponent(engineId)}`;
      const line = lineSchema.parse(await call("GET", `/v1/convai/conversation/token?${query}`));
      return { token: line.token, conversationId: line.conversation_id };
    },
  };
}
