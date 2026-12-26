import type { SearchSource } from "./engine/part-search";

/** Ports of the procurement module's web search (ADR-108), wired in src/composition; each has a fake. */

interface Usage {
  model: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** A language model with the provider's web search; it returns the pages found, never its own words. */
export interface PartFinder {
  readonly model: string;
  search(input: {
    system: string;
    prompt: string;
    maxSearches: number;
    maxOutputTokens: number;
  }): Promise<{
    result: { status: "ok"; sources: SearchSource[] } | { status: "unusable"; reason: string };
    usage: Usage[];
    searches: number;
  }>;
}

/** A language model that answers in a fixed JSON shape and has no tools. */
export interface PartSorter {
  readonly model: string;
  ask(input: {
    system: string;
    prompt: string;
    schema: Readonly<Record<string, unknown>>;
    maxOutputTokens: number;
  }): Promise<{
    result: { status: "ok"; output: unknown } | { status: "unusable"; reason: string };
    usage: Usage[];
  }>;
}

export interface PartSearchModels {
  finder: PartFinder;
  sorter: PartSorter;
}
