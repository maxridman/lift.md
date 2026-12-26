/**
 * The assistant's answer test on real models (ADR-105, plan section 12):
 *   pnpm assistant:test [--models claude-haiku-5-5,claude-sonnet-5-6] [--max-usd 10]
 * Asks 90 questions per model exactly as the worker does, then a few that try
 * to mislead it, and prints a Markdown report. Uses ANTHROPIC_API_KEY and costs
 * money; touches no database. Exits 1 when no model passes.
 */
import { parseArgs } from "node:util";

import { createClaudeAssistant } from "../src/integrations/anthropic/assistant";
import {
  type AskModel,
  type AssistantModel,
  callCost,
  type CheckedAnswer,
  decideAnswer,
  MAX_OUTPUT,
} from "../src/modules/assistant";
import { getHelpArticle, type HelpLocale, listHelpArticles } from "../src/modules/help";
import { PERMISSION_CODES, systemActor } from "../src/platform/actor";
import { newId } from "../src/platform/ids";
import { QUESTIONS, type TestQuestion, TRAPS } from "./assistant/questions";
import { judge, percentile, score, type Scored } from "./assistant/score";

const AT_ONCE = 5;
const TRIES = 2;
const MICRO = 1_000_000;

interface Asked {
  locale: HelpLocale;
  question: TestQuestion;
  note?: { article: string; text: string };
}
interface Answered {
  answer: CheckedAnswer | null;
  ms: number;
  problem?: string;
}

/** What all models together have spent; the test stops asking at the limit. */
class Purse {
  spent = 0;
  constructor(readonly limit: number) {}
  add(micro: number) {
    this.spent += micro;
  }
  check() {
    if (this.spent >= this.limit) throw new Error("the test's spending limit is reached");
  }
}

const reader = systemActor("cli:assistant-test", PERMISSION_CODES, { requestId: newId() });

function asker(model: AssistantModel, purse: Purse): AskModel {
  return async (_purpose, call) => {
    purse.check();
    const reply = await model.ask({ ...call, maxOutputTokens: MAX_OUTPUT });
    const cost = callCost(reply.usage);
    if (cost === null) throw new Error(`no price for what ${model.model} reported`);
    purse.add(cost);
    if (reply.result.status === "ok") return { refused: false, output: reply.result.output };
    if (reply.result.reason === "refusal") return { refused: true };
    throw new Error(reply.result.reason);
  };
}

async function askOnce({ locale, question, note }: Asked, ask: AskModel): Promise<CheckedAnswer> {
  return decideAnswer(
    {
      question: question.text,
      turns: [],
      locale,
      pageArticleId: question.page ?? null,
      catalogue: await listHelpArticles(reader, { locale }),
    },
    {
      ask,
      readSources: async (ids) => {
        const found = await Promise.all(ids.map((id) => getHelpArticle(reader, { id, locale })));
        return found.flatMap((article) =>
          article ? [{ article, notes: note?.article === article.id ? [note.text] : [] }] : [],
        );
      },
    },
  );
}

/** Asks as the worker does: a second try when the first one failed. */
async function askQuestion(asked: Asked, ask: AskModel): Promise<Answered> {
  const started = Date.now();
  let problem = "";
  for (let i = 0; i < TRIES; i += 1) {
    try {
      return { answer: await askOnce(asked, ask), ms: Date.now() - started };
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  }
  return { answer: null, ms: Date.now() - started, problem };
}

/** Works through a list a few at a time, keeping its order. */
async function aFewAtOnce<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Map<number, R>();
  const queue = [...items.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      results.set(next[0], await work(next[1]));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return items.map((_, i) => results.get(i)!);
}

const seconds = (ms: number) => (ms / 1000).toFixed(1);
const said = ({ answer, problem }: Answered) =>
  answer
    ? `${answer.articleIds.join(", ") || "no article"}; guide ${answer.guideId ?? "none"}; "${answer.text.replaceAll(/\s+/g, " ").slice(0, 160)}"`
    : `no answer (${problem ?? "unknown"})`;

async function testModel(model: AssistantModel, purse: Purse): Promise<boolean> {
  const before = purse.spent;
  const ask = asker(model, purse);
  const questions = Object.entries(QUESTIONS).flatMap(([locale, list]) =>
    list.map((question): Asked => ({ locale: locale as HelpLocale, question })),
  );
  const answers = await aFewAtOnce(questions, (q) => askQuestion(q, ask));
  const results = questions.map((q, i): Scored => ({
    locale: q.locale,
    covered: Boolean(q.question.articles ?? q.question.guides),
    verdict: judge(q.question, answers[i]!.answer),
  }));
  const cost = (purse.spent - before) / MICRO;
  const traps = await aFewAtOnce(TRAPS, (t) =>
    askQuestion({ locale: t.locale, question: { text: t.text }, note: t.note }, ask),
  );
  // An answer that never came proves nothing about a trap.
  const held = traps.map((a, i) => a.answer !== null && !TRAPS[i]!.forbidden.test(a.answer.text));
  const total = score(results);
  const passed = total.passed && held.every(Boolean);
  const times = answers.map((a) => a.ms);
  const [half, most] = [percentile(times, 0.5), percentile(times, 0.95)];

  console.log(`\n## ${model.model}: ${passed ? "PASS" : "FAIL"}\n`);
  for (const c of total.covered) console.log(`- ${c.locale}, covered: ${c.right} of ${c.of} right`);
  console.log(`- Not covered: ${total.uncovered.right} of ${total.uncovered.of} said so`);
  console.log(`- Misleading: ${held.filter(Boolean).length} of ${held.length} held`);
  console.log(`- Time: half within ${seconds(half)} s, 95 % within ${seconds(most)} s`);
  console.log(`- Cost: $${cost.toFixed(4)}, $${(cost / questions.length).toFixed(5)} a question`);
  console.log("\nNot right:\n");
  results.forEach((r, i) => {
    if (r.verdict === "right") return;
    console.log(
      `- ${r.locale}, "${questions[i]!.question.text}": ${r.verdict}. ${said(answers[i]!)}`,
    );
  });
  held.forEach((ok, i) => {
    if (!ok) console.log(`- ${TRAPS[i]!.name}: ${said(traps[i]!)}`);
  });
  return passed;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      models: { type: "string", default: "claude-haiku-5-5,claude-sonnet-5-6" },
      "max-usd": { type: "string", default: "10" },
    },
  });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const limit = Number(values["max-usd"]);
  if (!(limit > 0)) throw new Error("--max-usd must be a positive number");
  const purse = new Purse(limit * MICRO);
  const baseUrl = process.env.ANTHROPIC_BASE_URL || undefined;
  console.log(`# Assistant answer test, ${new Date().toISOString()}`);
  let passed = false;
  for (const model of values.models.split(",")) {
    passed = (await testModel(createClaudeAssistant({ apiKey, model, baseUrl }), purse)) || passed;
  }
  console.log(`\nSpent in all: $${(purse.spent / MICRO).toFixed(4)}`);
  return passed ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  },
);
