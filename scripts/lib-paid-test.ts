/** Shared by the tests on real, paid models: `pnpm assistant:test` and `pnpm parts:test`. */

export const MICRO = 1_000_000;

/** What the whole test has spent; it stops asking at the limit. */
export class Purse {
  spent = 0;
  constructor(readonly limit: number) {}
  add(micro: number) {
    this.spent += micro;
  }
  check() {
    if (this.spent >= this.limit) throw new Error("the test's spending limit is reached");
  }
}

/** The limit from `--max-usd`. */
export function purseOf(maxUsd: string): Purse {
  const limit = Number(maxUsd);
  if (!(limit > 0)) throw new Error("--max-usd must be a positive number");
  return new Purse(limit * MICRO);
}

/** Works through a list a few at a time, keeping its order. */
export async function aFewAtOnce<T, R>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Map<number, R>();
  const queue = [...items.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      results.set(next[0], await work(next[1]));
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return items.map((_, i) => results.get(i)!);
}
