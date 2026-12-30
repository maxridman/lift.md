import { z } from "zod";

import { Forbidden, NotFound } from "@/platform/problem";

import { type Link, type Tool, tool, type ToolContext } from "./kit";
import {
  bankIncoming,
  billingMonth,
  clientMoney,
  companyFigures,
  debtors,
  payments,
} from "./money";
import { companyRegister, exchangeRates, help, myMail, news, staff } from "./office";
import { clientCard, elevatorCard, findClient, findElevator } from "./register";
import {
  projectCard,
  projects,
  purchases,
  roster,
  sales,
  serviceQueue,
  stoppedElevators,
  tasks,
  tenders,
} from "./work";

export const NOTE_UNANSWERED = "note_unanswered";

const noteUnanswered = tool({
  name: NOTE_UNANSWERED,
  description:
    "Keeps the caller's last question, as they said it, because you could not answer it, so the missing part can be added. Not for a section the caller has no access to.",
  input: z.object({}),
  // The turn writes down the caller's own words: a letter she reads can't put its text there.
  run: () => Promise.resolve({ data: { noted: true } }),
});

/**
 * Everything the secretary can look up (ADR-123). Each one only reads. There
 * is no payroll tool on purpose (Max, 2026-12-30), and no tool that writes.
 */
export const TOOLS: readonly Tool[] = [
  findClient,
  clientCard,
  clientMoney,
  debtors,
  payments,
  billingMonth,
  bankIncoming,
  findElevator,
  elevatorCard,
  stoppedElevators,
  serviceQueue,
  projects,
  projectCard,
  purchases,
  sales,
  tenders,
  roster,
  tasks,
  companyFigures,
  staff,
  myMail,
  news,
  help,
  exchangeRates,
  companyRegister,
  noteUnanswered,
];
const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: Readonly<Record<string, unknown>>;
}

/** As the model gets them: the same text every time, so the provider can keep it in its cache. */
export const TOOL_SPECS: readonly ToolSpec[] = TOOLS.map(({ name, description, input }) => {
  const schema = Object.entries(z.toJSONSchema(input, { io: "input" }));
  // The provider knows the dialect; the "$schema" line would only cost tokens.
  const input_schema = Object.fromEntries(schema.filter(([key]) => key !== "$schema"));
  return { name, description, input_schema };
});

export interface ToolRun {
  /** JSON text for the model. */
  content: string;
  links: Link[];
  outcome: "ok" | "no_access" | "error";
  /** Something broke on our side; the turn logs it. */
  error?: unknown;
}

const said = (data: unknown) => JSON.stringify(data);

/** For the calls past the most one step may make. */
export const TOO_MANY: ToolRun = {
  content: said({ error: "Too many searches at once. Ask for fewer." }),
  links: [],
  outcome: "error",
};

/** Runs one tool with the caller's rights; never throws, so one failure doesn't end the answer. */
export async function runTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolRun> {
  const found = BY_NAME.get(name);
  const failed = (error: string, cause?: unknown): ToolRun => ({
    content: said({ error }),
    links: [],
    outcome: "error",
    ...(cause ? { error: cause } : {}),
  });
  if (!found) return failed("No such tool.");
  const parsed = found.input.safeParse(input);
  if (!parsed.success) {
    const wrong = parsed.error.issues.map((i) => i.path.join(".") || "input").join(", ");
    return failed(`Wrong input: ${wrong}.`);
  }
  try {
    const { data, links = [] } = await found.run(ctx, parsed.data);
    return { content: said(data), links, outcome: "ok" };
  } catch (error) {
    if (error instanceof Forbidden) {
      return { content: said({ no_access: true }), links: [], outcome: "no_access" };
    }
    if (error instanceof NotFound) return failed("That record no longer exists.");
    return failed("The search did not work. Say so, and offer to try again.", error);
  }
}
