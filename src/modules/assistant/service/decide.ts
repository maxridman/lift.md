import type { HelpLocale } from "@/modules/help";

import {
  ANSWER_SCHEMA,
  ANSWER_SYSTEM,
  answerPrompt,
  type ArticleSource,
  type CatalogueItem,
  type CheckedAnswer,
  PICK_SCHEMA,
  pickPrompt,
  pickSystem,
  readAnswer,
  readPick,
  type Turn,
} from "../engine/prompt";

/**
 * How a question becomes an answer (ADR-105, plan section 5): which articles,
 * then the answer from those articles. Who pays and where the articles come
 * from is the caller's: the worker, and the answer test on real models.
 */
export const NOT_COVERED: CheckedAnswer = {
  answered: false,
  text: "",
  guideId: null,
  articleIds: [],
  companyRule: false,
};

/** The model said nothing usable; another try may do better. */
export class Unusable extends Error {}

export type Said = { refused: true } | { refused: false; output: unknown };
export type AskModel = (
  purpose: "pick" | "answer",
  call: { system: string; prompt: string; schema: Readonly<Record<string, unknown>> },
) => Promise<Said>;

export async function decideAnswer(
  input: {
    question: string;
    turns: readonly Turn[];
    locale: HelpLocale;
    pageArticleId: string | null;
    catalogue: readonly CatalogueItem[];
  },
  deps: { ask: AskModel; readSources: (ids: readonly string[]) => Promise<ArticleSource[]> },
): Promise<CheckedAnswer> {
  const { question, turns, locale, pageArticleId, catalogue } = input;
  const picked = await deps.ask("pick", {
    system: pickSystem(catalogue),
    prompt: pickPrompt({ question, turns, pageArticleId }),
    schema: PICK_SCHEMA,
  });
  if (picked.refused) return NOT_COVERED;
  const ids = readPick(
    picked.output,
    catalogue.map((a) => a.id),
  );
  if (!ids) throw new Unusable("pick");
  const sources = await deps.readSources(ids);
  if (sources.length === 0) return NOT_COVERED;
  const said = await deps.ask("answer", {
    system: ANSWER_SYSTEM,
    prompt: answerPrompt({ question, turns, locale, sources }),
    schema: ANSWER_SCHEMA,
  });
  if (said.refused) return NOT_COVERED;
  const checked = readAnswer(said.output, sources);
  if (!checked) throw new Unusable("answer");
  return checked;
}
