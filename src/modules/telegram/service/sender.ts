import type { ServicingDeps } from "@/modules/servicing";
import { actorOnBehalfOf } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import type { LinkRow } from "../db/links";
import { type BotLocale, linkLocale, botText, wordsLocale } from "../engine/texts";
import type { TgUser } from "../schemas";

/** One step of the bot's work on an update: its transaction, clock and request id. */
export interface IntakeStep {
  tx: DbExecutor;
  now: Date;
  requestId: string;
  /** A model reads report words before the bot answers (the `telegram.understand` job). */
  understands?: boolean;
  /** Voice notes are transcribed, so the bot asks about one once it is heard. */
  hears?: boolean;
  /** Servicing's dependencies (the closed-month lock): a technician's stop applies at once. */
  servicing?: ServicingDeps;
}

export type Translate = ReturnType<typeof botText>;

/** A linked sender acting as themselves, with the language the bot answers them in. */
export interface Sender {
  actor: ActorContext;
  link: LinkRow;
  t: Translate;
}

export async function senderOf(
  step: IntakeStep,
  link: LinkRow,
  from: Pick<TgUser, "language_code">,
  /**
   * The message being answered (CRM revision 2 T1): its own language wins, so
   * a request is answered in the language it was written or spoken in; the
   * person's /language choice is the fallback (buttons, reminders).
   */
  words?: { text?: string | null; spokenLanguage?: string | null; forwarded?: boolean },
): Promise<Sender | null> {
  // The sender's own permissions, as they are now: the bot sees only what the sender may see.
  const actor = await actorOnBehalfOf(step.tx, {
    userId: link.userId,
    job: "telegram",
    requestId: step.requestId,
    now: step.now,
  });
  if (!actor) return null;
  return { actor, link, t: botText(replyLocale(link, words, from.language_code)) };
}

/**
 * The language the bot answers a message in (CRM revision 2 T1): the
 * message's own words, else the person's /language choice or Telegram's.
 * Words forwarded from someone else are not the sender's own (Max
 * 2026-12-20), so they don't choose it. The understand job reads the words
 * in this language too, so one answer never mixes two languages.
 */
export function replyLocale(
  link: LinkRow,
  words?: { text?: string | null; spokenLanguage?: string | null; forwarded?: boolean },
  languageCode?: string | null,
): BotLocale {
  const own =
    words && !words.forwarded ? wordsLocale(words.text ?? "", words.spokenLanguage) : null;
  return own ?? linkLocale(link, languageCode);
}
