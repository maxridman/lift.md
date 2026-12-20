import type { Db } from "@/platform/db/transaction";
import { markProcessed } from "@/platform/outbox";

import { selectLiveLinkByTg } from "../db/links";
import { lockConversation, selectMessage } from "../db/messages";
import { selectTranscript } from "../db/suggestions";
import { linkLocale } from "../engine/texts";
import {
  buildUnderstandInput,
  parseUnderstanding,
  UNDERSTAND_PROMPT,
  UNDERSTAND_SCHEMA,
  type Understanding,
} from "../engine/understand";
import type { FieldReportStructurer } from "../ports";
import { replyKind, replyToWords } from "./intake";
import { replyLocale } from "./sender";
import { spendPaid } from "./structure";

/**
 * Reading a report's words before its lift is known (M5, ADR-063 amendment;
 * Max 2026-12-13: the bot talks "as a real human engineer"). Runs for text
 * the intake deferred (`telegram.words.ready.v1`) and for every voice note's
 * transcript (`telegram.transcript.ready.v1`). The model call happens
 * outside any transaction; the reply (`replyToWords`) in one. If the model
 * is missing, refuses or fails, the bot answers from the raw words at once
 * rather than retrying: the sender is waiting for a question.
 */
export const UNDERSTAND_SUBSCRIBER = "telegram.understand";

const SPOKEN = new Set(["voice", "audio"]);

export interface UnderstandDeps {
  /** Unset (no ANTHROPIC_API_KEY): the bot matches the raw words. */
  understander?: FieldReportStructurer;
  now?: () => Date;
}

export type UnderstandOutcome = "asked" | "skipped" | "waiting" | "duplicate";

/** Worker handler for `telegram.words.ready.v1` and `telegram.transcript.ready.v1`. */
export async function understandMessage(
  db: Db,
  deps: UnderstandDeps,
  job: { messageId: string; eventId: string },
): Promise<{ outcome: UnderstandOutcome; understood?: boolean }> {
  const now = deps.now ?? (() => new Date());
  const row = await selectMessage(db, job.messageId);
  if (!row || row.status !== "awaiting_target" || !row.userId) return { outcome: "skipped" };

  const parts = [row.text?.trim() ?? ""];
  let spokenLanguage: string | null = null;
  if (SPOKEN.has(row.kind)) {
    const transcript = await selectTranscript(db, row.id);
    // The transcript's own event runs this again.
    if (!transcript) return { outcome: "waiting" };
    parts.push(transcript.text.trim());
    spokenLanguage = transcript.language ?? null;
  }
  const words = parts.filter(Boolean).join("\n");
  // Only words the bot will answer reach the paid model (checked again under locks).
  const open = await lockConversation(db, row.chatId, row.tgUserId);
  if ((await replyKind(db, row, open, now())) === "skip") return { outcome: "skipped" };

  let understood: Understanding | null = null;
  // Past today's limit the bot answers from the raw words.
  if (deps.understander && words && (await spendPaid(db, row.tgUserId, "llm", now()))) {
    const link = await selectLiveLinkByTg(db, row.tgUserId);
    // The problem is said back in the reply's own language (`replyToWords`), never another.
    const locale = link
      ? replyLocale(link, { text: words, spokenLanguage, forwarded: row.forwarded })
      : linkLocale(link);
    try {
      const result = await deps.understander.structure({
        system: UNDERSTAND_PROMPT,
        report: buildUnderstandInput({
          text: words,
          replyLanguage: locale === "ru" ? "ru" : "ro",
        }),
        schema: UNDERSTAND_SCHEMA,
      });
      if (result.status === "ok") understood = parseUnderstanding(result.output);
    } catch {
      // Provider down or refused: the raw words still get an answer below.
      understood = null;
    }
  }

  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, UNDERSTAND_SUBSCRIBER, job.eventId))) {
      return { outcome: "duplicate" as const };
    }
    const outcome = await replyToWords(
      { tx, now: now(), requestId: job.eventId },
      row.id,
      words,
      understood,
    );
    return { outcome, understood: understood !== null };
  });
}
