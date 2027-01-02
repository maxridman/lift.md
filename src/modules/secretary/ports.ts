import type { CallLocale, VoiceModel } from "./engine/limits";
import type { ToolSpec } from "./tools";

/** Ports of the secretary module (ADR-123), wired in src/composition; each has a fake. */

export interface TalkUsage {
  model: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/**
 * A message in the provider's own shape; blocks go back exactly as they came.
 * "system" is a word from us in the middle of the talk, after the caller's.
 */
export interface TalkMessage {
  role: "user" | "assistant" | "system";
  content: string | readonly Readonly<Record<string, unknown>>[];
}
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export type TalkEvent =
  /** What the request has used so far; the last one is final. */
  | { type: "usage"; usage: TalkUsage }
  | { type: "text"; text: string }
  | {
      type: "done";
      stop: "end_turn" | "tool_use" | "refusal" | "max_tokens" | "other";
      content: readonly Readonly<Record<string, unknown>>[];
      calls: ToolCall[];
    };

/** A language model that streams its words and may ask for tools. */
export interface TalkModel {
  stream(request: {
    model: string;
    system: string;
    messages: readonly TalkMessage[];
    tools: readonly ToolSpec[];
    /** False on the last step, so the model has to answer. */
    allowTools: boolean;
    maxOutputTokens: number;
    signal: AbortSignal;
  }): AsyncIterable<TalkEvent>;
}

/** What the provider's voice engine for one language is set to. */
export interface EngineConfig {
  locale: CallLocale;
  name: string;
  /** Our voice service's address; the provider connects to it. */
  url: string;
  voiceId: string;
  voiceModel: VoiceModel;
  /** 0.7 to 1.2; v4 ignores it. */
  speed: number;
  /** 0 to 1. */
  stability: number;
  maxSeconds: number;
}
/** Who signs the provider's connections to us. */
export interface EngineIdentity {
  engineId: string;
  issuer: string;
  keys: { kid: string; pub: string }[];
}
/** An engine as the provider now has it. */
export interface EngineState extends EngineIdentity {
  /** False: a call with our own first words is refused; she waits for the caller to speak. */
  greets: boolean;
}

/** What the provider says about a conversation; its words are for our log only. */
export interface LineReport {
  /** False while the provider is still closing it. */
  over: boolean;
  status: string;
  error: string | null;
  ending: string | null;
  /** The plan it was charged on. */
  plan: string | null;
}

export interface VoiceProvider {
  /** Used when the settings name no voice. */
  readonly defaultVoiceId: string;
  /** Creates the engine, or sets the existing one to this config. */
  saveEngine(config: EngineConfig, engineId: string | null): Promise<EngineState>;
  /** The engine's current signing keys. */
  readEngine(engineId: string): Promise<EngineState>;
  /** A one-time pass for one browser, and the conversation it opens. */
  openLine(engineId: string): Promise<{ token: string; conversationId: string }>;
  /** How a conversation went, without what was said. */
  readLine(conversationId: string): Promise<LineReport>;
  /** Opens a short test line without a caller and says how it ended. */
  tryLine(engineId: string): Promise<string>;
}

/** The provider answered with an error status, so nothing was done and nothing is billed. */
export function refusedStatus(error: unknown): number | null {
  return error instanceof Error && "status" in error && typeof error.status === "number"
    ? error.status
    : null;
}
