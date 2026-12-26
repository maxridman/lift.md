/** Fake for procurement's `PartFinder` port: finds what a test queued, keeps the prompts. */
interface Source {
  url: string;
  title: string;
  quotes: string[];
}
const USAGE = {
  model: "claude-sonnet-5-6",
  input: 50_000,
  cacheWrite: 0,
  cacheRead: 0,
  output: 1000,
};

export function createFakeWebSearch() {
  const asked: string[] = [];
  const queue: ({ sources: Source[] } | { reason: string } | Error)[] = [];
  return {
    model: "claude-sonnet-5-6",
    asked,
    find(sources: Source[]) {
      queue.push({ sources });
    },
    unusable(reason: string) {
      queue.push({ reason });
    },
    fail(error: Error) {
      queue.push(error);
    },
    async search(input: { prompt: string }) {
      asked.push(input.prompt);
      const next = queue.shift() ?? { reason: "nothing_queued" };
      if (next instanceof Error) throw next;
      const result =
        "sources" in next
          ? { status: "ok" as const, sources: next.sources }
          : { status: "unusable" as const, reason: next.reason };
      return { result, usage: [USAGE], searches: 2 };
    },
  };
}
