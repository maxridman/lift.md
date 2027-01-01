import { cancelTalk, reserveTalk, settleTalk } from "@/modules/assistant";
import { actorForOpenSession } from "@/modules/identity";
import { type ActorContext, authorize, can, type UserActor } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { type Db, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { cleanText, redactIdentifiers } from "@/platform/redact";

import {
  type CallRow,
  countQuestion,
  insertLookup,
  insertUnanswered,
  lockCall,
  markLive,
  selectCall,
  selectEngine,
  selectPerson,
  selectSettings,
} from "../db/secretary";
import {
  type CallLocale,
  FILLER_MS,
  LOST_MS,
  MAX_HEARD,
  MAX_OUTPUT,
  MAX_SAID,
  MAX_STEPS,
  MAX_TOOLS_AT_ONCE,
  MAX_TURNS,
  MODEL_IDS,
  TURN_MS,
} from "../engine/limits";
import { PHRASES, REMINDER, systemPrompt } from "../engine/persona";
import { otherLanguage } from "../engine/language";
import { speechCleaner } from "../engine/speech";
import { fillersFor, withoutFillers } from "../engine/waiting";
import {
  type EngineIdentity,
  refusedStatus,
  type TalkMessage,
  type TalkModel,
  type TalkUsage,
  type ToolCall,
} from "../ports";
import { NOTE_UNANSWERED, runTool, TOO_MANY, TOOL_SPECS } from "../tools";
import { text as plain } from "../tools/kit";
import { Refs } from "../tools/refs";
import { finish } from "./calls";
import { clock, type ClockDeps } from "./clock";
import { characterOf, formatOf } from "./format";

/*
 * Answering one question of a call, in the voice service (ADR-123). The
 * caller's rights are loaded again for every question. The model gets the
 * words of the call and the tools, never a query or an id; what it says goes
 * out as it is written. A new question stops the answer in progress.
 */
const CALL = "secretary.call" as const;

/** One conversation the voice service is in. */
export interface Conversation {
  callId: string;
  userId: string;
  sessionId: string;
  locale: CallLocale;
  /** The records named so far, in this call only. */
  refs: Refs;
}

/** What the provider has heard and what she has said, oldest first. */
export interface Said {
  role: "user" | "agent";
  content: string;
}

export interface TurnDeps extends ClockDeps {
  model: TalkModel;
  /** Stops the answer: the person has spoken again or hung up. */
  signal: AbortSignal;
  /** Sends words to the voice. */
  say: (text: string) => void;
  onError?: (error: unknown) => void;
  /** How the answer went, for the log: no words. Not called when the call was over. */
  onAnswer?: (facts: AnswerFacts) => void;
  /** Silence before "one moment" (tests). */
  fillerMs?: readonly number[];
}
export interface AnswerFacts {
  /** From the question to her own first word, "one moment" not counted; null when she said none. */
  firstWordMs: number | null;
  /** Requests to the model. */
  steps: number;
  /** She didn't speak the language of the call. */
  otherLanguage: boolean;
}
/** "over": the call has ended or its caller has lost access; close the connection. */
export type TurnOutcome = "answered" | "stopped" | "over" | "budget" | "failed";

/** Whose signature a connection for this engine must carry; null for an engine that isn't ours. */
export async function getEngineIdentity(
  db: Db,
  ctx: ActorContext,
  input: { engineId: string },
): Promise<EngineIdentity | null> {
  authorize(ctx, CALL);
  const row = await selectEngine(db, { engineId: input.engineId });
  return row ? { engineId: row.engineId, issuer: row.issuer, keys: row.keys } : null;
}

/** The provider connected for a conversation; null unless it is a call we asked for. */
export async function answerCall(
  db: Db,
  ctx: ActorContext,
  line: { conversationId: string; engineId: string },
  deps: ClockDeps = {},
): Promise<Conversation | null> {
  authorize(ctx, CALL);
  const now = clock(deps);
  const row = await markLive(db, line, now, new Date(now.getTime() - LOST_MS));
  if (!row) return null;
  const { id: callId, userId, sessionId, locale } = row;
  return { callId, userId, sessionId, locale, refs: new Refs() };
}

/** Whether the call still goes on: hung up, or replaced by a newer one, it does not. */
export async function isCallLive(
  db: Db,
  ctx: ActorContext,
  input: { callId: string },
): Promise<boolean> {
  authorize(ctx, CALL);
  return (await selectCall(db, input.callId))?.status === "live";
}

/** The connection is gone: the call is over and its cost is written. */
export async function finishCall(
  db: Db,
  ctx: ActorContext,
  input: { callId: string },
  deps: ClockDeps = {},
): Promise<void> {
  authorize(ctx, CALL);
  await inTransaction(db, (tx) =>
    finish(tx, ctx, input.callId, { failure: null, now: clock(deps) }),
  );
}

/** The call so far as the model gets it: words only, starting with the caller's. */
function historyOf(said: readonly Said[], { refs, locale }: Conversation): TalkMessage[] {
  const turns = said
    .slice(-MAX_TURNS)
    .map((t) => ({
      role: t.role === "user" ? ("user" as const) : ("assistant" as const),
      content: redactIdentifiers(
        cleanText(t.role === "user" ? t.content : withoutFillers(t.content, locale), MAX_HEARD),
      ).trim(),
    }))
    .filter((t) => t.content);
  const first = turns.findIndex((t) => t.role === "user");
  const messages: TalkMessage[] = first < 0 ? [] : turns.slice(first);
  const recent = refs.recent();
  const last = messages.at(-1);
  if (last?.role !== "user" || typeof last.content !== "string" || recent.length === 0) {
    return messages;
  }
  const known = recent.map((r) => `${r.ref} = ${plain(r.label, 120)}`).join("; ");
  const blocks = [
    { type: "text", text: last.content },
    { type: "text", text: `[Records already looked up in this call: ${known}]` },
  ];
  return [...messages.slice(0, -1), { role: "user", content: blocks }];
}

function weekday(now: Date): string {
  return now.toLocaleDateString("en-GB", { weekday: "long", timeZone: "Europe/Chisinau" });
}

/** Says "one moment" when nothing has been said for a while. */
function filler(say: (text: string) => void, phrases: readonly string[], after: readonly number[]) {
  const timers = phrases.map((phrase, i) => setTimeout(() => say(phrase), after[i] ?? 0));
  return () => timers.forEach(clearTimeout);
}

class OverBudget extends Error {}
class Declined extends Error {}

interface Turn {
  db: Db;
  ctx: ActorContext;
  talk: Conversation;
  caller: UserActor;
  deps: TurnDeps;
  signal: AbortSignal;
  system: string;
  model: string;
  /** What the caller has just said. */
  asked: string;
  /** Text on its way to the voice. */
  speak: (chunk: string) => void;
  /** Requests to the model so far. */
  steps: number;
}
interface Step {
  content: TalkMessage["content"];
  calls: ToolCall[];
}

/** One request to the model: hold its cost, stream its words, write its real cost. */
async function ask(turn: Turn, messages: readonly TalkMessage[], allowTools: boolean) {
  const { db, ctx, talk, deps, signal, system, model } = turn;
  const size = system.length + JSON.stringify([TOOL_SPECS, messages]).length;
  const call = { userId: talk.userId, model, promptChars: size, maxOutputTokens: MAX_OUTPUT };
  const held = await reserveTalk(db, ctx, call, clock(deps));
  if (held === "budget") throw new OverBudget();
  if (held === "no_price") throw new Error(`no price for ${model}`);
  if (signal.aborted) {
    await cancelTalk(db, ctx, held, clock(deps));
    signal.throwIfAborted();
  }
  let used: TalkUsage | null = null;
  let step: Step | null = null;
  let stop = "";
  try {
    const request = { model, system, messages, tools: TOOL_SPECS, allowTools, signal };
    for await (const event of deps.model.stream({ ...request, maxOutputTokens: MAX_OUTPUT })) {
      if (event.type === "usage") used = event.usage;
      else if (event.type === "text") turn.speak(event.text);
      else {
        stop = event.stop;
        step = { content: event.content, calls: event.stop === "tool_use" ? event.calls : [] };
      }
    }
  } catch (error) {
    // Refused at once: free. Cut off midway: what went in is known, what came out is not, so the most.
    if (refusedStatus(error) !== null && !used) await cancelTalk(db, ctx, held, clock(deps));
    else if (used) {
      await settleTalk(db, ctx, held, [{ ...used, output: MAX_OUTPUT }], clock(deps));
    }
    throw error;
  }
  if (used) await settleTalk(db, ctx, held, [used], clock(deps));
  if (stop === "refusal") throw new Declined();
  if (!step) throw new Error("the model's answer was cut off");
  return step;
}

/** Runs the tools the model asked for, with the caller's rights, and keeps what they opened. */
async function look(turn: Turn, calls: readonly ToolCall[]): Promise<TalkMessage> {
  const { db, talk, caller, deps } = turn;
  const context = { db, actor: caller, locale: talk.locale, now: clock(deps), refs: talk.refs };
  const runs = await Promise.all(
    calls.map((c, i) => (i < MAX_TOOLS_AT_ONCE ? runTool(context, c.name, c.input) : TOO_MANY)),
  );
  const unanswered = calls.some((c, i) => c.name === NOTE_UNANSWERED && runs[i]!.outcome === "ok");
  await inTransaction(db, async (tx) => {
    // An answer that was just stopped may still be writing its own.
    await lockCall(tx, talk.callId);
    for (const [i, run] of runs.entries()) {
      const { name } = calls[i]!;
      if (run.error) deps.onError?.(run.error);
      const { callId } = talk;
      // An unknown name comes from the model, so it isn't written as a tool's.
      const known = TOOL_SPECS.some((t) => t.name === name);
      await insertLookup(tx, {
        callId,
        tool: known ? name : "unknown",
        outcome: run.outcome,
        links: run.links,
      });
    }
    const question = redactIdentifiers(cleanText(turn.asked, 300)).trim().slice(0, 300);
    if (unanswered && question) {
      await insertUnanswered(tx, { id: newId(context.now), locale: talk.locale, question });
    }
  });
  return {
    role: "user",
    content: runs.map((run, i) => ({
      type: "tool_result",
      tool_use_id: calls[i]!.id,
      content: run.content,
      ...(run.outcome === "error" ? { is_error: true } : {}),
    })),
  };
}

/** Up to MAX_STEPS requests, with the tools' answers in between. */
async function converse(turn: Turn, said: readonly Said[]): Promise<void> {
  // Kept in place once sent: the provider checks that nothing before her thinking has changed.
  const reminder: TalkMessage = { role: "system", content: REMINDER[turn.talk.locale] };
  const messages = [...historyOf(said, turn.talk), reminder];
  for (let step = 1; step <= MAX_STEPS; step++) {
    turn.steps = step;
    const answer = await ask(turn, messages, step < MAX_STEPS);
    if (answer.calls.length === 0) return;
    turn.signal.throwIfAborted();
    messages.push({ role: "assistant", content: answer.content });
    messages.push(await look(turn, answer.calls), reminder);
    turn.signal.throwIfAborted();
  }
}

async function callerOf(
  db: Db,
  ctx: ActorContext,
  talk: Conversation,
  now: Date,
): Promise<{ row: CallRow | null; caller: UserActor | null }> {
  const row = await selectCall(db, talk.callId);
  if (row?.status !== "live") return { row: null, caller: null };
  const { userId, sessionId } = talk;
  const lookup = { userId, sessionId, requestId: ctx.requestId, now };
  const caller = await actorForOpenSession(db, lookup);
  return { row, caller: caller && can(caller, CALL) ? caller : null };
}

/** Answers what was just said. Never throws: a failure is said, not shown. */
export async function answerTurn(
  db: Db,
  ctx: ActorContext,
  talk: Conversation,
  said: readonly Said[],
  deps: TurnDeps,
): Promise<TurnOutcome> {
  authorize(ctx, CALL);
  try {
    return await handleTurn(db, ctx, talk, said, deps);
  } catch (error) {
    // Even the caller could not be read: the database is away.
    if (deps.signal.aborted) return "stopped";
    deps.onError?.(error);
    deps.say(PHRASES[talk.locale].failed);
    return "failed";
  }
}

async function handleTurn(
  db: Db,
  ctx: ActorContext,
  talk: Conversation,
  said: readonly Said[],
  deps: TurnDeps,
): Promise<TurnOutcome> {
  // Nothing new was said: the provider noticed a silence.
  if (said.at(-1)?.role !== "user" || !said.at(-1)?.content.trim()) return "answered";
  const phrases = PHRASES[talk.locale];
  const cleaner = speechCleaner(MAX_SAID);
  const now = clock(deps);
  const started = Date.now();
  let firstWordMs: number | null = null;
  let answer = "";
  const out = (text: string) => {
    if (!text || deps.signal.aborted) return;
    deps.say(text);
  };
  const { row, caller } = await callerOf(db, ctx, talk, now);
  if (!row) return "over";
  if (!caller) {
    out(phrases.noAccess);
    return "over";
  }
  const [settings, person] = await Promise.all([selectSettings(db), selectPerson(db, talk.userId)]);
  const question = said.filter((t) => t.role === "user").length;
  const quiet = filler(out, fillersFor(talk.locale, question), deps.fillerMs ?? FILLER_MS);
  const speak = (text: string) => {
    if (!text.trim() && !answer) return;
    quiet();
    firstWordMs ??= Date.now() - started;
    answer += text;
    out(text);
  };
  const turn: Turn = {
    db,
    ctx,
    talk,
    caller,
    deps,
    signal: AbortSignal.any([deps.signal, AbortSignal.timeout(TURN_MS)]),
    system: systemPrompt({
      character: characterOf(settings),
      format: formatOf(person),
      caller: { name: caller.name ?? "", role: caller.role },
      locale: talk.locale,
      today: `${todayInChisinau(now)}, ${weekday(now)}`,
    }),
    model: MODEL_IDS[settings.model],
    asked: said.at(-1)!.content,
    speak: (chunk) => speak(cleaner.push(chunk)),
    steps: 0,
  };
  try {
    await converse(turn, said);
    speak(cleaner.end());
    if (!answer) throw new Error("the model said nothing");
    return "answered";
  } catch (error) {
    if (deps.signal.aborted) return "stopped";
    if (error instanceof OverBudget) {
      out(phrases.budget);
      return "budget";
    }
    if (error instanceof Declined) {
      out(phrases.declined);
      return "answered";
    }
    deps.onError?.(error);
    out(phrases.failed);
    return "failed";
  } finally {
    quiet();
    // A question stopped in a pause comes again, whole: it counts once.
    if (!deps.signal.aborted) await countQuestion(db, talk.callId).catch(deps.onError);
    deps.onAnswer?.({
      firstWordMs,
      steps: turn.steps,
      otherLanguage: otherLanguage(answer, talk.locale),
    });
  }
}
