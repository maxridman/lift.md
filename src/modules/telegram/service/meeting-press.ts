import { answerMeeting, getMeeting, type MeetingAnswer } from "@/modules/tasks";
import { can } from "@/platform/actor";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import type { ChatRow } from "../db/chats";
import type { LinkRow } from "../db/links";
import { type BotLocale, botText, linkLocale } from "../engine/texts";
import type { InlineKeyboard } from "../ports";
import type { TgUpdate } from "../schemas";
import { queueMessage } from "./outbound";
import { type IntakeStep, senderOf } from "./sender";

/**
 * Going, Maybe and Not going under a meeting invite in the person's private
 * chat (ADR-099): the answer is saved as the person who pressed, exactly as
 * in the CRM, with its audit row and the organiser's notice.
 */
const WORK = "tasks.work";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
type Answer = Exclude<MeetingAnswer, "pending">;
const CODES: Readonly<Record<"g" | "m" | "n", Answer>> = {
  g: "going",
  m: "maybe",
  n: "not_going",
};
const LETTER: Readonly<Record<Answer, "g" | "m" | "n">> = {
  going: "g",
  maybe: "m",
  not_going: "n",
};
const PRESS = new RegExp(`^mt:(${UUID}):([gmn])$`);

/** "mt:<meeting id>:g|m|n", 41 bytes (Telegram allows 64). */
export function encodeMeetingAnswer(meetingId: string, answer: Answer): string {
  return `mt:${meetingId}:${LETTER[answer]}`;
}

export function decodeMeetingPress(
  data: string | undefined,
): { meetingId: string; answer: Answer } | null {
  const match = PRESS.exec(data ?? "");
  return match ? { meetingId: match[1]!, answer: CODES[match[2] as "g" | "m" | "n"] } : null;
}

export function isMeetingData(data: string | undefined): boolean {
  return (data ?? "").startsWith("mt:");
}

/** One row of answer buttons, in the person's language. */
export function meetingAnswerRow(locale: BotLocale, meetingId: string): InlineKeyboard[number] {
  const t = botText(locale);
  return [
    { text: t("meetingGoingButton"), data: encodeMeetingAnswer(meetingId, "going") },
    { text: t("meetingMaybeButton"), data: encodeMeetingAnswer(meetingId, "maybe") },
    { text: t("meetingNotGoingButton"), data: encodeMeetingAnswer(meetingId, "not_going") },
  ];
}

type Callback = NonNullable<TgUpdate["callback_query"]>;

export async function meetingPress(
  step: IntakeStep,
  chat: ChatRow,
  callback: Callback,
  link: LinkRow,
): Promise<"meeting_answered" | "button_refused"> {
  const press = decodeMeetingPress(callback.data);
  const sender = await senderOf(step, link, callback.from);
  const reply = (text: string) =>
    queueMessage(step.tx, {
      cause: ["meeting-press", callback.id],
      tgChatId: chat.tgChatId,
      callbackId: callback.id,
      text,
    });
  // A meeting's words are shown only in the person's private chat with the bot.
  if (!press || !sender || !can(sender.actor, WORK) || chat.kind !== "private") {
    await reply(botText(linkLocale(link, callback.from.language_code))("meetingCantAnswer"));
    return "button_refused";
  }
  try {
    await answerMeeting(
      step.tx,
      sender.actor,
      { id: press.meetingId, answer: press.answer },
      { now: () => step.now },
    );
    const meeting = await getMeeting(step.tx, sender.actor, { id: press.meetingId });
    await reply(
      sender.t("meetingAnswerSaved", {
        title: meeting.title,
        answer: sender.t(`meetingAnswer_${press.answer}`),
      }),
    );
    return "meeting_answered";
  } catch (error) {
    if (!(error instanceof NotFound || error instanceof Forbidden || error instanceof Conflict)) {
      throw error;
    }
    await reply(
      error instanceof Conflict ? sender.t("meetingWasCancelled") : sender.t("meetingCantAnswer"),
    );
    return "button_refused";
  }
}
