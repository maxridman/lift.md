/**
 * The part search test on the real web (ADR-108, plan criterion 5):
 *   pnpm parts:test [--model claude-sonnet-5-6] [--max-usd 8]
 * Looks for 30 real part numbers and 3 invented ones exactly as the worker
 * does and prints a Markdown report. Uses ANTHROPIC_API_KEY and costs money;
 * touches no database. Exits 1 when too few numbers are found or an invented
 * one is shown as exact. Whether each exact offer is the right part, and its
 * price still on the page, a person checks by opening the links.
 */
import { parseArgs } from "node:util";

import { createClaudeAssistant } from "../src/integrations/anthropic/assistant";
import { createClaudeWebSearch } from "../src/integrations/anthropic/web-search";
import { searchCost } from "../src/modules/assistant";
import { findOffers, type PartSearchModels, type Pay } from "../src/modules/procurement";
import { aFewAtOnce, MICRO, type Purse, purseOf } from "./lib-paid-test";
import { ENOUGH, INVENTED_PARTS, REAL_PARTS, type TestPart } from "./parts/parts";

const AT_ONCE = 4;
type Offers = Awaited<ReturnType<typeof findOffers>>;
type Found = { part: TestPart; offers: Offers; problem?: string };

function payFrom(purse: Purse): Pay {
  return async (spend, run) => {
    purse.check();
    const reply = await run();
    const cost = searchCost(reply.usage, "searches" in reply ? reply.searches : 0);
    if (cost === null) throw new Error(`no price for what ${spend.model} reported`);
    purse.add(cost);
    return reply;
  };
}

async function look(part: TestPart, models: PartSearchModels, pay: Pay): Promise<Found> {
  const query = {
    partName: part.name,
    partNumber: part.number,
    make: part.make,
    model: null,
    note: null,
  };
  try {
    const offers = await findOffers(query, { models, pay, found: null, keep: async () => {} });
    return { part, offers };
  } catch (error) {
    const problem = error instanceof Error ? error.message || error.name : String(error);
    return { part, offers: [], problem };
  }
}

const exact = (found: Found) => found.offers.filter((o) => o.match === "exact");

function report(found: Found) {
  const { part, offers, problem } = found;
  const count = `${exact(found).length} exact of ${offers.length}`;
  console.log(`\n### ${part.make} ${part.number}: ${problem ? `failed (${problem})` : count}\n`);
  for (const o of offers) {
    console.log(`- ${o.match}, ${o.priceText ?? "no price"}, ${o.title} <${o.url}>`);
  }
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      model: { type: "string", default: "claude-sonnet-5-6" },
      "max-usd": { type: "string", default: "8" },
    },
  });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const options = { apiKey, model: values.model, baseUrl: process.env.ANTHROPIC_BASE_URL };
  const models = {
    finder: createClaudeWebSearch(options),
    sorter: createClaudeAssistant({ ...options, timeoutMs: 90_000 }),
  };
  const purse = purseOf(values["max-usd"]);
  const pay = payFrom(purse);
  const parts = [...REAL_PARTS, ...INVENTED_PARTS];
  const all = await aFewAtOnce(parts, AT_ONCE, (part) => look(part, models, pay));
  const real = all.slice(0, REAL_PARTS.length);
  const invented = all.slice(REAL_PARTS.length);
  const hits = real.filter((f) => exact(f).length > 0).length;
  // A search that failed proves nothing about an invented number.
  const held = invented.filter((f) => !f.problem && exact(f).length === 0).length;
  const passed = hits >= ENOUGH && held === invented.length;

  console.log(`# Part search test, ${values.model}, ${new Date().toISOString()}\n`);
  console.log(`- Result: ${passed ? "PASS, if the links below hold" : "FAIL"}`);
  console.log(`- Real numbers with an exact offer: ${hits} of ${real.length}, ${ENOUGH} needed`);
  console.log(`- Invented numbers without one: ${held} of ${invented.length}`);
  console.log(`- Failed searches: ${all.filter((f) => f.problem).length}`);
  const usd = purse.spent / MICRO;
  console.log(`- Cost: $${usd.toFixed(2)}, $${(usd / all.length).toFixed(3)} a part`);
  all.forEach(report);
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
