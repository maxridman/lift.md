import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { getHelpArticle, getHelpForPage, getHelpGuide, type HelpGuideView } from "@/modules/help";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import {
  countAsked,
  failStale,
  insertAudio,
  insertQuestion,
  moveSpeech,
  type QuestionRow,
  selectAudio,
  selectLastConversation,
  selectOwnQuestion,
} from "../db/assistant";
import { type Failure, MAX_AUDIO_BYTES, QUESTIONS_PER_DAY, STALE_MS } from "../engine/limits";
import { askByVoiceSchema, askQuestionSchema, guideIdSchema, questionIdSchema } from "../schemas";
import { clock, type ClockDeps, dayStart } from "./clock";

/*
 * Asking the assistant (ADR-105 step 2). A question is a row and an event in
 * one transaction; the worker answers it (service/answer.ts). Only its author
 * ever reads it. The audit row, the event and the logs hold ids and lengths.
 */
const USE = "assistant.use" as const;
const HELP = "help.read" as const;
const SHOWN = 30;
const HOUR_MS = 3_600_000;
/** The panel goes on with the last conversation for this long. */
const CONVERSATION_MS = 12 * HOUR_MS;

export const QUESTION_ASKED = "assistant.question.asked.v1";
export const ANSWER_SUBSCRIBER = "assistant.answer";
export const SPEECH_REQUESTED = "assistant.speech.requested.v1";
export const SPEAK_SUBSCRIBER = "assistant.speak";

export interface QuestionView {
  id: string;
  conversationId: string;
  /** Null while a spoken question is not transcribed yet. */
  text: string | null;
  spoken: boolean;
  state: "pending" | "answered" | "not_covered" | "failed";
  answer: string | null;
  companyRule: boolean;
  failure: Failure | null;
  /** The articles the answer came from, titled in the reader's language. */
  articles: { id: string; title: string }[];
  /** The on-screen guide offered with the answer. */
  guide: { id: string; title: string } | null;
  /** The answer read aloud: not asked for, being made, ready to play, or it didn't work. */
  speech: "none" | "pending" | "ready" | "failed";
}

function stateOf(row: QuestionRow): QuestionView["state"] {
  if (row.status === "failed") return "failed";
  if (row.status !== "answered") return "pending";
  return row.answered ? "answered" : "not_covered";
}

/** Titles come from the help as this person sees it now, so a lost right hides them. */
async function viewOf(ctx: ActorContext, row: QuestionRow, locale: string): Promise<QuestionView> {
  const found = await Promise.all(row.articleIds.map((id) => getHelpArticle(ctx, { id, locale })));
  const guide = row.guideId ? await getHelpGuide(ctx, { id: row.guideId, locale }) : null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    text: row.body,
    spoken: row.spoken,
    state: stateOf(row),
    answer: row.answer,
    companyRule: row.companyRule,
    failure: row.failure,
    articles: found.flatMap((a) => (a ? [{ id: a.id, title: a.text.title }] : [])),
    guide: guide ? { id: guide.id, title: guide.title } : null,
    speech: row.speech === "waiting" || row.speech === "working" ? "pending" : row.speech,
  };
}

function authorizeUse(ctx: ActorContext): string {
  authorize(ctx, USE);
  authorize(ctx, HELP);
  return actingUser(ctx, USE);
}

type Place = z.output<typeof askByVoiceSchema>;
type Said = { text: string } | { recording: Recording };
export interface Recording {
  bytes: Uint8Array;
  mimeType: "audio/mp4" | "audio/webm";
}

async function saveQuestion(
  db: Db,
  ctx: ActorContext,
  by: string,
  place: Place & { locale: string },
  said: Said,
  deps: ClockDeps,
): Promise<QuestionView> {
  const page = await getHelpForPage(ctx, { path: place.path, locale: place.locale });
  const now = clock(deps);
  const id = newId(now);
  const text = "text" in said ? said.text : null;
  const row = await inTransaction(db, async (tx) => {
    await failStale(tx, { before: new Date(now.getTime() - STALE_MS), now, authorId: by });
    if ((await countAsked(tx, by, dayStart(now))) >= QUESTIONS_PER_DAY) {
      throw new Conflict("assistant_daily_limit");
    }
    await insertQuestion(tx, {
      id,
      conversationId: place.conversationId,
      authorId: by,
      locale: place.locale,
      pageArticleId: page?.id ?? null,
      body: text,
      spoken: text === null,
      speak: place.speak,
      createdAt: now,
    }).catch((error: unknown) => {
      if (postgresError(error)?.constraint === "question_open_uq") {
        throw new Conflict("assistant_busy");
      }
      throw error;
    });
    if ("recording" in said) {
      await insertAudio(tx, {
        questionId: id,
        kind: "question",
        createdAt: now,
        ...said.recording,
      });
    }
    await recordAudit(tx, ctx, {
      action: "assistant.question.ask",
      entityType: "assistant_question",
      entityId: id,
      before: null,
      after: {
        length: text?.length ?? null,
        spoken: text === null,
        pageArticleId: page?.id ?? null,
      },
    });
    await emit(tx, ctx, {
      type: QUESTION_ASKED,
      aggregateType: "assistant_question",
      aggregateId: id,
      payload: { questionId: id },
    });
    return (await selectOwnQuestion(tx, id, by))!;
  });
  return viewOf(ctx, row, place.locale);
}

export async function askQuestion(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof askQuestionSchema> & { locale: string },
  deps: ClockDeps = {},
): Promise<QuestionView> {
  const by = authorizeUse(ctx);
  const { text, ...place } = askQuestionSchema.parse(input);
  return saveQuestion(db, ctx, by, { ...place, locale: input.locale }, { text }, deps);
}

/** What the browsers record: WebM (EBML header) or MP4 ("ftyp" box), whatever the request says. */
function recordingType(bytes: Uint8Array): Recording["mimeType"] | null {
  const starts = (at: number, values: readonly number[]) =>
    values.every((v, i) => bytes[at + i] === v);
  if (starts(0, [0x1a, 0x45, 0xdf, 0xa3])) return "audio/webm";
  return starts(4, [0x66, 0x74, 0x79, 0x70]) ? "audio/mp4" : null;
}

/** A question said into the microphone; the worker transcribes it, then answers it. */
export async function askByVoice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof askByVoiceSchema> & { locale: string },
  bytes: Uint8Array,
  deps: ClockDeps = {},
): Promise<QuestionView> {
  const by = authorizeUse(ctx);
  const place = askByVoiceSchema.parse(input);
  const mimeType = recordingType(bytes);
  if (!mimeType || bytes.byteLength > MAX_AUDIO_BYTES) {
    throw new ValidationFailed([{ path: "audio", code: "assistant_recording" }]);
  }
  const recording = { bytes, mimeType };
  return saveQuestion(db, ctx, by, { ...place, locale: input.locale }, { recording }, deps);
}

/** Asks for the answer to be read aloud; it is made once and kept for a day. */
export async function requestSpeech(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof questionIdSchema> & { locale: string },
): Promise<QuestionView> {
  const by = authorizeUse(ctx);
  const { id } = questionIdSchema.parse(input);
  const row = await inTransaction(db, async (tx) => {
    const own = await selectOwnQuestion(tx, id, by);
    if (!own?.answer) throw new NotFound();
    // Asked twice, or already there: nothing more to make.
    const moved = await moveSpeech(tx, id, ["none", "failed"], "waiting");
    if (!moved) return own;
    await recordAudit(tx, ctx, {
      action: "assistant.answer.speak",
      entityType: "assistant_question",
      entityId: id,
      before: null,
      after: { length: own.answer.length },
    });
    await emitSpeech(tx, ctx, id);
    return moved;
  });
  return viewOf(ctx, row, input.locale);
}

export async function emitSpeech(tx: DbExecutor, ctx: ActorContext, id: string): Promise<void> {
  await emit(tx, ctx, {
    type: SPEECH_REQUESTED,
    aggregateType: "assistant_question",
    aggregateId: id,
    payload: { questionId: id },
  });
}

/** The spoken answer to one of the person's own questions. */
export async function getMySpeech(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof questionIdSchema>,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const by = authorizeUse(ctx);
  const { id } = questionIdSchema.parse(input);
  const own = await selectOwnQuestion(db, id, by);
  const found = own ? await selectAudio(db, id, "answer") : null;
  if (!found) throw new NotFound();
  return { bytes: found.bytes, mimeType: found.mimeType };
}

/** One of the person's own questions, for the panel that waits for its answer. */
export async function getMyQuestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof questionIdSchema> & { locale: string },
): Promise<QuestionView> {
  const by = authorizeUse(ctx);
  const { id } = questionIdSchema.parse(input);
  const row = await selectOwnQuestion(db, id, by);
  if (!row) throw new NotFound();
  return viewOf(ctx, row, input.locale);
}

/** The person's last conversation, when it is recent. */
export async function getMyConversation(
  db: DbExecutor,
  ctx: ActorContext,
  input: { locale: string },
  deps: ClockDeps = {},
): Promise<QuestionView[]> {
  const by = authorizeUse(ctx);
  const rows = await selectLastConversation(db, by, {
    since: new Date(clock(deps).getTime() - CONVERSATION_MS),
    limit: SHOWN,
  });
  return Promise.all(rows.map((r) => viewOf(ctx, r, input.locale)));
}

/** The guide behind "Show Me", read again on the click: the person's rights may have changed. */
export async function getAssistantGuide(
  ctx: ActorContext,
  input: z.input<typeof guideIdSchema> & { locale: string },
): Promise<HelpGuideView> {
  authorizeUse(ctx);
  const { guideId } = guideIdSchema.parse(input);
  const guide = await getHelpGuide(ctx, { id: guideId, locale: input.locale });
  if (!guide) throw new NotFound();
  return guide;
}
