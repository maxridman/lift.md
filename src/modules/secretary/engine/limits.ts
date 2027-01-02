/** Limits of the voice secretary (ADR-123); the database repeats some of them. */
export const LOCALES = ["ro", "ru", "en"] as const;
export type CallLocale = (typeof LOCALES)[number];

export const CALL_STATUSES = ["requested", "ready", "live", "ended", "failed"] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];
export const OPEN_STATUSES = ["requested", "ready", "live"] as const satisfies CallStatus[];

/** Why a call did not start; the panel has a sentence for each. */
export const CALL_FAILURES = ["budget", "not_configured", "no_access", "unavailable"] as const;
export type CallFailure = (typeof CALL_FAILURES)[number];

/** Longest call, set at the provider too. */
export const MAX_CALL_SECONDS = 600;
export const CALLS_PER_DAY = 30;
/** A call with no line after this is given up, so the person can call again. */
export const CONNECT_MS = 60_000;
/** An answered call never ends later than this after it was asked for. */
export const LOST_MS = (MAX_CALL_SECONDS + 120) * 1000;
/** Calls, what they opened and unanswered questions are deleted after this many days. */
export const KEEP_DAYS = 90;
/** The provider's signing keys are read again when older than this. */
export const KEYS_FRESH_MS = 60 * 60_000;

/** Requests to the model for one answer: a search, a card, another card, the answer. */
export const MAX_STEPS = 6;
/** Searches at once; each may read a whole list. */
export const MAX_TOOLS_AT_ONCE = 8;
/** The answer is short; the rest is room for the model's thinking and tool calls. */
export const MAX_OUTPUT = 2048;
/** Longest text spoken for one question, in characters: about two minutes. */
export const MAX_SAID = 1800;
/** Turns of the call the model gets. */
export const MAX_TURNS = 40;
/** Longest single thing said that is passed on. */
export const MAX_HEARD = 2000;
/** Silence before "one moment", and before the second one. The provider's own pause comes on top. */
export const FILLER_MS = [1_200, 7_000] as const;
/** One answer may take this long in all. */
export const TURN_MS = 45_000;

/** Rows a tool hands to the model; the rest is a count. */
export const ROWS = 15;
/** Longest free text in a tool's answer. */
export const MAX_TEXT = 300;
/** Records a call shows on the screen. */
export const MAX_LINKS = 60;

export const TONES = ["warm", "neutral", "formal"] as const;
export type Tone = (typeof TONES)[number];
export const LENGTHS = ["short", "normal", "detailed"] as const;
export type AnswerLength = (typeof LENGTHS)[number];
/** Her speech: `v4` is the livelier one and has no speed setting, `flash` the older one. */
export const VOICE_MODELS = ["v4", "flash"] as const;
export type VoiceModel = (typeof VOICE_MODELS)[number];
export const MODELS = ["fast", "thorough"] as const;
export type ModelChoice = (typeof MODELS)[number];
/** The quick one answers most calls; the thorough one costs about 20 times more. */
export const MODEL_IDS = {
  fast: "claude-haiku-5-5",
  thorough: "claude-sonnet-5-6",
} as const satisfies Record<ModelChoice, string>;

export const MAX_NAME = 40;
export const MAX_ADDRESS = 60;
export const MAX_INSTRUCTIONS = 1000;
/** The provider's own ranges for a voice, in hundredths. */
export const SPEED = { min: 70, max: 120 } as const;
export const STABILITY = { min: 0, max: 100 } as const;
