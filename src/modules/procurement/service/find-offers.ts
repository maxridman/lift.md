import {
  type Candidate,
  checkCandidates,
  MAX_WEB_SEARCHES,
  type PartQuery,
  type SearchSource,
} from "../engine/part-search";
import {
  SEARCH_SYSTEM,
  searchPrompt,
  SORT_SCHEMA,
  SORT_SYSTEM,
  sortPrompt,
  sourcesToSort,
} from "../engine/part-search-prompt";
import type { PartFinder, PartSearchModels, PartSorter } from "../ports";

/**
 * How a part becomes a list of offers (ADR-108): one call that searches the
 * web, one that sorts what was found, then the engine's own checks. Who pays
 * and where the pages are kept is the caller's: the worker, and the test on
 * real part numbers.
 */

/** Thinking included. */
const FIND_OUTPUT = 8192;
const SORT_OUTPUT = 8192;
/**
 * The most text the search call can be given: every search's pages are read
 * again on each later step. Reserved, not sent; what is really used is paid.
 */
const FIND_CHARS = 300_000;

/** The model said nothing usable; another try may do better. */
export class Unusable extends Error {}
/** The model declined; another try would too. */
export class Declined extends Error {}

export type Spend = {
  purpose: "find" | "sort" | "read";
  model: string;
  promptChars: number;
  maxOutputTokens: number;
  maxSearches: number;
};
type FinderReply = Awaited<ReturnType<PartFinder["search"]>>;
type SorterReply = Awaited<ReturnType<PartSorter["ask"]>>;
/** Makes one paid call; throws when it may not be made. */
export type Pay = <T extends FinderReply | SorterReply>(
  spend: Spend,
  run: () => Promise<T>,
) => Promise<T>;

export function assertUsable(result: { status: string; reason?: string }): void {
  if (result.status === "ok") return;
  if (result.reason === "refusal") throw new Declined();
  throw new Unusable(result.reason);
}

async function find(query: PartQuery, finder: PartFinder, pay: Pay): Promise<SearchSource[]> {
  const { result } = await pay(
    {
      purpose: "find",
      model: finder.model,
      promptChars: FIND_CHARS,
      maxOutputTokens: FIND_OUTPUT,
      maxSearches: MAX_WEB_SEARCHES,
    },
    () =>
      finder.search({
        system: SEARCH_SYSTEM,
        prompt: searchPrompt(query),
        maxSearches: MAX_WEB_SEARCHES,
        maxOutputTokens: FIND_OUTPUT,
      }),
  );
  assertUsable(result);
  return result.status === "ok" ? sourcesToSort(result.sources) : [];
}

async function sort(
  query: PartQuery,
  sources: readonly SearchSource[],
  sorter: PartSorter,
  pay: Pay,
): Promise<Candidate[]> {
  const call = { system: SORT_SYSTEM, prompt: sortPrompt(query, sources), schema: SORT_SCHEMA };
  const { result } = await pay(
    {
      purpose: "sort",
      model: sorter.model,
      promptChars: call.system.length + call.prompt.length + JSON.stringify(call.schema).length,
      maxOutputTokens: SORT_OUTPUT,
      maxSearches: 0,
    },
    () => sorter.ask({ ...call, maxOutputTokens: SORT_OUTPUT }),
  );
  assertUsable(result);
  const checked =
    result.status === "ok"
      ? checkCandidates(result.output, { sources, partNumber: query.partNumber })
      : null;
  if (!checked) throw new Unusable("sort");
  return checked;
}

export async function findOffers(
  query: PartQuery,
  deps: {
    models: PartSearchModels;
    pay: Pay;
    /** Pages an earlier try already paid for. */
    found: SearchSource[] | null;
    keep: (sources: SearchSource[]) => Promise<void>;
  },
): Promise<Candidate[]> {
  let sources = deps.found;
  if (!sources) {
    sources = await find(query, deps.models.finder, deps.pay);
    await deps.keep(sources);
  }
  return sources.length === 0 ? [] : sort(query, sources, deps.models.sorter, deps.pay);
}
