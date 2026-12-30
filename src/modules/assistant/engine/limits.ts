/** Limits of the CRM assistant (ADR-105 step 2); the database repeats the text ones. */
export const MAX_QUESTION = 1000;
/** Longest answer kept and shown. */
export const MAX_ANSWER = 2000;
export const QUESTIONS_PER_DAY = 40;
/** Earlier questions of the conversation the model gets. */
export const HISTORY_TURNS = 4;
/** Articles read for one answer. */
export const MAX_ARTICLES = 3;
/** Tries per question before it is given up. */
export const MAX_ATTEMPTS = 3;
/** A worker holds a question this long; a crashed one frees it after. */
export const LEASE_MS = 150_000;
/** A question with no answer after this is given up, so its author can ask again. */
export const STALE_MS = 5 * 60_000;
/** Questions and answers are deleted after this many days (plan, section 10). */
export const KEEP_DAYS = 90;
/** Share of the monthly budget at which the Global Admin is told. */
export const WARN_SHARE = 0.8;
/**
 * Each budget line has its own monthly limit and its own calls: the assistant
 * itself; purchasing: the parts search (ADR-108) and suppliers' answers (ADR-109);
 * and the voice secretary (ADR-123).
 */
export const LINES = ["assistant", "search", "secretary"] as const;
export type BudgetLine = (typeof LINES)[number];
export const LINE_PURPOSES = {
  assistant: ["pick", "answer", "hear", "speak"],
  search: ["find", "sort", "read"],
  secretary: ["voice", "talk"],
} as const satisfies Record<BudgetLine, readonly string[]>;
export type Purpose = (typeof LINE_PURPOSES)[BudgetLine][number];
export const lineOf = (purpose: Purpose): BudgetLine =>
  LINES.find((line) => (LINE_PURPOSES[line] as readonly string[]).includes(purpose)) ??
  "assistant";
/** The highest monthly budget the settings accept, in US cents. */
export const MAX_BUDGET_CENTS = 100_000;

export const QUESTION_STATUSES = ["waiting", "working", "answered", "failed"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** Why a question got no answer; the panel has a sentence for each. */
export const FAILURES = [
  "budget",
  "not_configured",
  "no_access",
  "not_heard",
  "unavailable",
] as const;
export type Failure = (typeof FAILURES)[number];

/** Longest recorded question; the panel stops the microphone there. */
export const MAX_VOICE_SECONDS = 60;
/** A minute of phone audio at the usual bit rates; also the most a stored recording may take. */
export const MAX_AUDIO_BYTES = 1_500_000;
/** Longest text read aloud. */
export const MAX_SPOKEN = 1200;
/** Paid readings of one answer; more presses after failures don't spend the month's budget. */
export const READINGS_PER_ANSWER = 3;
/** Erased once transcribed. The sweep runs every 10 minutes, so an hour is the latest. */
export const KEEP_QUESTION_AUDIO_MS = 50 * 60_000;
/** A spoken answer is made once and kept this long. */
export const KEEP_ANSWER_AUDIO_MS = 24 * 60 * 60_000;

export const SPEECH_STATUSES = ["none", "waiting", "working", "ready", "failed"] as const;
export type SpeechStatus = (typeof SPEECH_STATUSES)[number];
