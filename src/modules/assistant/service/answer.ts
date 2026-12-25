import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { getHelpArticle, type HelpLocale, listHelpArticles, listHelpNotes } from "@/modules/help";
import { actorOnBehalfOf } from "@/modules/identity";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { cleanText } from "@/platform/redact";

import {
  claimQuestion,
  deleteAudio,
  deleteOldAudio,
  deleteOldQuestions,
  failStaleSpeech,
  failStale,
  finishQuestion,
  moveSpeech,
  type QuestionRow,
  releaseQuestion,
  resetLostSpeech,
  saveTranscript,
  selectAudio,
  selectEarlierTurns,
} from "../db/assistant";
import { hearingCost, maxCallCost } from "../engine/cost";
import {
  type Failure,
  HISTORY_TURNS,
  KEEP_ANSWER_AUDIO_MS,
  KEEP_DAYS,
  KEEP_QUESTION_AUDIO_MS,
  LEASE_MS,
  MAX_ATTEMPTS,
  MAX_QUESTION,
  STALE_MS,
} from "../engine/limits";
import {
  ANSWER_SCHEMA,
  ANSWER_SYSTEM,
  answerPrompt,
  type ArticleSource,
  type CheckedAnswer,
  PICK_SCHEMA,
  pickPrompt,
  pickSystem,
  readAnswer,
  readPick,
  type Turn,
} from "../engine/prompt";
import { type AssistantModel, isPermanent, type Transcriber, wasRefusedByProvider } from "../ports";
import { emitSpeech } from "./ask";
import { cancelPaidCall, reservePaidCall, settleCall, settleModelCall } from "./budget";
import { clock, type ClockDeps } from "./clock";

/*
 * Answering a question in the worker (ADR-105, plan section 5). Two model
 * calls: which articles, then the answer from those articles. The worker
 * acts with the person's own rights as they are now, so a deactivated person
 * gets nothing and an article or guide they can't use is never offered.
 */
const USE = "assistant.use" as const;
/** The answer is short; the rest is room for the model's thinking. */
const MAX_OUTPUT = 4096;
const DAY_MS = 86_400_000;

export interface AnswerDeps extends ClockDeps {
  /** Undefined without ANTHROPIC_API_KEY. */
  model?: AssistantModel;
  /** Undefined without ELEVENLABS_API_KEY. */
  transcriber?: Transcriber;
}

export type AnswerOutcome = "answered" | "not_covered" | "skipped" | Failure;

const jobSchema = z.object({ questionId: z.uuid() });

/** Ends the question with a reason its author sees; no retry. */
class GiveUp extends Error {
  constructor(readonly failure: Failure) {
    super(failure);
  }
}
/** The model said nothing usable; another try may do better. */
class Unusable extends Error {}

const NOT_COVERED: CheckedAnswer = {
  answered: false,
  text: "",
  guideId: null,
  articleIds: [],
  companyRule: false,
};

type Outcome = Parameters<typeof finishQuestion>[2];
type Heard = QuestionRow & { body: string };

interface Asking {
  db: Db;
  worker: ActorContext;
  model: AssistantModel;
  question: Heard;
  deps: ClockDeps;
}

type Said = { refused: true } | { refused: false; output: unknown };

/** One paid model call: reserve, ask, settle. */
async function askModel(
  { db, worker, model, question, deps }: Asking,
  purpose: "pick" | "answer",
  call: { system: string; prompt: string; schema: Readonly<Record<string, unknown>> },
): Promise<Said> {
  const maxCostMicroUsd = maxCallCost(model.model, {
    promptChars: call.system.length + call.prompt.length + JSON.stringify(call.schema).length,
    maxOutputTokens: MAX_OUTPUT,
  });
  // A model without a price here can't be kept inside the budget.
  if (maxCostMicroUsd === null) throw new GiveUp("not_configured");
  const id = await reservePaidCall(
    db,
    worker,
    {
      questionId: question.id,
      userId: question.authorId,
      provider: "anthropic",
      purpose,
      model: model.model,
      maxCostMicroUsd,
    },
    clock(deps),
  );
  if (!id) throw new GiveUp("budget");
  let reply;
  try {
    reply = await model.ask({ ...call, maxOutputTokens: MAX_OUTPUT });
  } catch (error) {
    // No answer at all (a timeout) may still be billed: that reservation stays.
    if (wasRefusedByProvider(error)) await cancelPaidCall(db, id, clock(deps));
    throw error;
  }
  await settleModelCall(db, id, reply.usage, clock(deps));
  if (reply.result.status === "ok") return { refused: false, output: reply.result.output };
  if (reply.result.reason === "refusal") return { refused: true };
  throw new Unusable(reply.result.reason);
}

async function readSources(
  db: DbExecutor,
  person: ActorContext,
  ids: readonly string[],
  locale: HelpLocale,
): Promise<ArticleSource[]> {
  const found: ArticleSource[] = [];
  for (const id of ids) {
    const article = await getHelpArticle(person, { id, locale });
    if (!article) continue;
    const { notes } = await listHelpNotes(db, person, { articleId: id, locale });
    found.push({ article, notes: notes.map((n) => n.text) });
  }
  return found;
}

async function answerFrom(asking: Asking, person: ActorContext): Promise<CheckedAnswer> {
  const { db, question } = asking;
  const locale = question.locale as HelpLocale;
  const catalogue = await listHelpArticles(person, { locale });
  const turns: Turn[] = await selectEarlierTurns(db, question, HISTORY_TURNS);
  const picked = await askModel(asking, "pick", {
    system: pickSystem(catalogue),
    prompt: pickPrompt({ question: question.body, turns, pageArticleId: question.pageArticleId }),
    schema: PICK_SCHEMA,
  });
  if (picked.refused) return NOT_COVERED;
  const ids = readPick(
    picked.output,
    catalogue.map((a) => a.id),
  );
  if (!ids) throw new Unusable("pick");
  const sources = await readSources(db, person, ids, locale);
  if (sources.length === 0) return NOT_COVERED;
  const said = await askModel(asking, "answer", {
    system: ANSWER_SYSTEM,
    prompt: answerPrompt({ question: question.body, turns, locale, sources }),
    schema: ANSWER_SCHEMA,
  });
  if (said.refused) return NOT_COVERED;
  const checked = readAnswer(said.output, sources);
  if (!checked) throw new Unusable("answer");
  return checked;
}

/** The slowest a recording's bytes can go by, so its size bounds its length. */
const MIN_BYTES_PER_SECOND = 1500;
/** The panel records at 32 kbit/s: how long a recording is by its size, silence included. */
const BYTES_PER_SECOND = 4000;

/** A spoken question's words: transcribed once, and the recording erased with it. */
async function hear(
  db: Db,
  worker: ActorContext,
  question: QuestionRow,
  deps: AnswerDeps,
): Promise<Heard> {
  if (question.body !== null) return { ...question, body: question.body };
  if (!deps.transcriber) throw new GiveUp("not_configured");
  const recording = await selectAudio(db, question.id, "question");
  if (!recording) throw new GiveUp("unavailable");
  const most = recording.bytes.byteLength / MIN_BYTES_PER_SECOND;
  const id = await reservePaidCall(
    db,
    worker,
    {
      questionId: question.id,
      userId: question.authorId,
      provider: "elevenlabs",
      purpose: "hear",
      model: deps.transcriber.model,
      maxCostMicroUsd: hearingCost(most),
    },
    clock(deps),
  );
  if (!id) throw new GiveUp("budget");
  let heard;
  try {
    heard = await deps.transcriber.transcribe({
      bytes: recording.bytes,
      name: recording.mimeType === "audio/mp4" ? "question.m4a" : "question.webm",
      mimeType: recording.mimeType,
    });
  } catch (error) {
    if (wasRefusedByProvider(error)) await cancelPaidCall(db, id, clock(deps));
    throw error;
  }
  // The provider bills the whole recording, and its words may end long before it does.
  const spoken = heard.seconds ?? most;
  const seconds = Math.max(spoken, recording.bytes.byteLength / BYTES_PER_SECOND);
  await settleCall(db, id, hearingCost(seconds), clock(deps));
  const body = cleanText(heard.text.trim(), MAX_QUESTION).trim();
  if (!body) throw new GiveUp("not_heard");
  await inTransaction(db, (tx) => saveTranscript(tx, question, body));
  return { ...question, body };
}

async function work(
  db: Db,
  worker: ActorContext,
  question: QuestionRow,
  deps: AnswerDeps,
): Promise<CheckedAnswer> {
  if (question.attempts > MAX_ATTEMPTS) throw new GiveUp("unavailable");
  if (!deps.model) throw new GiveUp("not_configured");
  const person = await actorOnBehalfOf(db, {
    userId: question.authorId,
    job: "assistant.answer",
    requestId: question.id,
    now: clock(deps),
  });
  if (!person || !can(person, USE) || !can(person, "help.read")) throw new GiveUp("no_access");
  const heard = await hear(db, worker, question, deps);
  return answerFrom({ db, worker, model: deps.model, question: heard, deps }, person);
}

/** Answers one question. Throws when another try is worth it; the job queue makes it. */
export async function answerQuestion(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: AnswerDeps = {},
): Promise<AnswerOutcome> {
  authorize(ctx, USE);
  const { questionId } = jobSchema.parse(job.payload);
  const started = clock(deps);
  const question = await claimQuestion(
    db,
    questionId,
    started,
    new Date(started.getTime() + LEASE_MS),
  );
  if (!question) return "skipped";
  let outcome: Outcome;
  try {
    const { text, answered, ...rest } = await work(db, ctx, question, deps);
    outcome = { status: "answered", answered, answer: text || null, ...rest };
  } catch (error) {
    if (error instanceof GiveUp) outcome = { status: "failed", failure: error.failure };
    else if (isPermanent(error) || question.attempts >= MAX_ATTEMPTS) {
      outcome = { status: "failed", failure: "unavailable" };
    } else {
      await releaseQuestion(db, question);
      throw error;
    }
  }
  const saved = await saveOutcome(db, ctx, question, outcome, deps).catch(
    async (error: unknown) => {
      // Free for the job's next try: with the lease held it would be passed over.
      await releaseQuestion(db, question);
      throw error;
    },
  );
  if (!saved) return "skipped";
  if (outcome.status === "failed") return outcome.failure;
  return outcome.answered ? "answered" : "not_covered";
}

function saveOutcome(
  db: Db,
  ctx: ActorContext,
  question: QuestionRow,
  outcome: Outcome,
  deps: ClockDeps,
): Promise<boolean> {
  return inTransaction(db, async (tx) => {
    if (!(await finishQuestion(tx, question, outcome, clock(deps)))) return false;
    await deleteAudio(tx, question.id, "question");
    if (question.speak && outcome.status === "answered" && outcome.answer) {
      await moveSpeech(tx, question.id, ["none"], "waiting");
      await emitSpeech(tx, ctx, question.id);
    }
    await recordAudit(tx, ctx, {
      action: "assistant.question.finish",
      entityType: "assistant_question",
      entityId: question.id,
      before: null,
      after:
        outcome.status === "failed"
          ? { failure: outcome.failure }
          : {
              answered: outcome.answered,
              length: outcome.answer?.length ?? 0,
              guideId: outcome.guideId,
              articleIds: outcome.articleIds,
            },
    });
    return true;
  });
}

/** The worker's sweep: erases old recordings, gives up questions left hanging, deletes old ones. */
export async function sweepAssistant(
  db: Db,
  ctx: ActorContext,
  deps: ClockDeps = {},
): Promise<{ failed: number; deleted: number; erased: number }> {
  authorize(ctx, USE);
  const now = clock(deps);
  const ago = (ms: number) => new Date(now.getTime() - ms);
  return inTransaction(db, async (tx) => {
    await failStaleSpeech(tx, ago(STALE_MS));
    await resetLostSpeech(tx);
    const done = {
      erased: await deleteOldAudio(tx, {
        question: ago(KEEP_QUESTION_AUDIO_MS),
        answer: ago(KEEP_ANSWER_AUDIO_MS),
      }),
      failed: await failStale(tx, { before: ago(STALE_MS), now }),
      deleted: await deleteOldQuestions(tx, ago(KEEP_DAYS * DAY_MS)),
    };
    if (done.erased || done.failed || done.deleted) {
      await recordAudit(tx, ctx, {
        action: "assistant.question.sweep",
        entityType: "assistant_question",
        entityId: "sweep",
        before: null,
        after: done,
      });
    }
    return done;
  });
}
