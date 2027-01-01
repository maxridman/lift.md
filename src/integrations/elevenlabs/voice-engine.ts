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
  baseUrl?: string;
  timeoutMs?: number;
  /** How long a test line is held open. */
  probeMs?: number;
  fetch?: typeof fetch;
}

export class VoiceEngineError extends Error {
  constructor(readonly status: number) {
    super(`ElevenLabs Speech Engine answered ${status}`);
  }
}

/** Both are made for calls; v4 Turbo is the livelier one and ignores the speed. */
const SPEECH_MODELS = { v4: "eleven_v4_turbo", flash: "eleven_flash_v2_5" } as const;

interface Config {
  locale: string;
  name: string;
  url: string;
  voiceId: string;
  voiceModel: keyof typeof SPEECH_MODELS;
  speed: number;
  stability: number;
  maxSeconds: number;
}

const engineSchema = z.object({
  speech_engine_id: z.string().min(1).max(200),
  overrides: z.object({ first_message: z.boolean().nullish() }).nullish(),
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

const reportSchema = z.object({
  status: z.string(),
  metadata: z
    .object({
      error: z
        .object({ code: z.union([z.number(), z.string()]).nullish(), reason: z.string().nullish() })
        .nullish(),
      termination_reason: z.string().nullish(),
      charging: z.object({ tier: z.string().nullish() }).nullish(),
    })
    .nullish(),
});
/** What a test line heard: the kinds of messages, never their content. */
const eventSchema = z.object({
  type: z.string().max(100),
  ping_event: z.object({ event_id: z.number() }).optional(),
});
const PROBE_MS = 8_000;
const OPEN_STATUSES = ["initiated", "in-progress", "processing"];
const REASON_CHARS = 300;
const short = (text: string | null | undefined) => text?.trim().slice(0, REASON_CHARS) || null;

/** Silence before the caller is taken to have left. */
const SILENCE_S = 60;
/** At most this many calls at once: the staff, not the public. */
const AT_ONCE = 5;

const bodyOf = (config: Config) => ({
  name: config.name,
  speech_engine: { ws_url: config.url },
  tts: {
    model_id: SPEECH_MODELS[config.voiceModel],
    voice_id: config.voiceId,
    speed: config.speed,
    stability: config.stability,
    // The model writes digits; the voice reads them.
    text_normalisation_type: "elevenlabs",
  },
  // We get the question in the first pause and think while the provider makes sure
  // the person has finished; if they go on, that answer is stopped. An eager turn
  // would save a little more, but it talks over people who pause to think.
  turn: {
    turn_eagerness: "normal",
    speculative_turn: true,
    silence_end_call_timeout: SILENCE_S,
  },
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
    return {
      engineId: engine.speech_engine_id,
      ...engine.upstream_auth,
      greets: engine.overrides?.first_message === true,
    };
  };
  const engine = (id: string) => `/v1/speech-engine/${encodeURIComponent(id)}`;

  return {
    defaultVoiceId: options.voiceId,
    async saveEngine(config: Config, engineId: string | null) {
      const body = bodyOf(config);
      const update = async (id: string) => identity(await call("PATCH", engine(id), body));
      if (engineId) return update(engineId);
      const made = identity(await call("POST", "/v1/speech-engine", body));
      // A new engine can come back without the right to a greeting of our own; a change sets it.
      return made.greets ? made : update(made.engineId).catch(() => made);
    },
    async readEngine(engineId: string) {
      return identity(await call("GET", engine(engineId)));
    },
    async openLine(engineId: string) {
      const query = `agent_id=${encodeURIComponent(engineId)}`;
      const line = lineSchema.parse(await call("GET", `/v1/convai/conversation/token?${query}`));
      return { token: line.token, conversationId: line.conversation_id };
    },
    /** The schema drops the transcript and the rest: only how it ended comes through. */
    async readLine(conversationId: string) {
      const path = `/v1/convai/conversations/${encodeURIComponent(conversationId)}`;
      const raw = await call("GET", path).catch((error: unknown) => {
        // We ask the provider to keep nothing, so a finished conversation may be gone.
        if (error instanceof VoiceEngineError && error.status === 404) return { status: "gone" };
        throw error;
      });
      const { status, metadata } = reportSchema.parse(raw);
      const error = metadata?.error;
      return {
        over: !OPEN_STATUSES.includes(status),
        status,
        error: error ? short([error.code, error.reason].filter((v) => v != null).join(" ")) : null,
        ending: short(metadata?.termination_reason),
        plan: short(metadata?.charging?.tier),
      };
    },
    /**
     * Opens a line of our own the way a browser does, without a microphone, and
     * tells how it ended. The WebSocket gives the provider's reason in words,
     * which the browser's WebRTC line doesn't. Costs a few seconds of voice.
     */
    async tryLine(engineId: string): Promise<string> {
      const query = `agent_id=${encodeURIComponent(engineId)}`;
      const { signed_url } = z
        .object({ signed_url: z.url().max(8000) })
        .parse(await call("GET", `/v1/convai/conversation/get-signed-url?${query}`));
      return holdLine(signed_url, options.probeMs ?? PROBE_MS);
    },
  };
}

function holdLine(url: string, holdMs: number): Promise<string> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    const heard = new Set<string>();
    const done = (ending: string) => {
      clearTimeout(timer);
      resolve(`${ending}; heard: ${[...heard].join(", ") || "nothing"}`);
      socket.close();
    };
    const timer = setTimeout(() => done("still open"), holdMs);
    socket.addEventListener("open", () =>
      socket.send(
        JSON.stringify({
          type: "conversation_initiation_client_data",
          conversation_config_override: { agent: { first_message: "Test." } },
        }),
      ),
    );
    socket.addEventListener("message", ({ data }) => {
      const event = eventSchema.safeParse(jsonOf(data));
      if (!event.success) return;
      heard.add(event.data.type);
      const ping = event.data.ping_event;
      if (ping) socket.send(JSON.stringify({ type: "pong", event_id: ping.event_id }));
    });
    // An error is always followed by a close.
    socket.addEventListener("close", ({ code, reason }) =>
      done(`closed ${code} ${short(reason) ?? "without a reason"}`),
    );
  });
}

function jsonOf(data: unknown): unknown {
  try {
    return typeof data === "string" ? JSON.parse(data) : null;
  } catch {
    return null;
  }
}
