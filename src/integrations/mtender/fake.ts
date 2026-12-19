/**
 * Fake TenderFeed (ADR-095): serves record packages held in memory, by their
 * latest stage date, 100 to a page like MTender. Local demos and e2e load the
 * recorded processes in tests/fixtures/mtender.
 */
import type { ChangedPage, TenderFeed } from "./types";

const PAGE = 100;

export type FakeTenderFeed = TenderFeed & {
  /** Publishes (or republishes) a process changed at `changedAt`. */
  put(ocid: string, json: unknown, changedAt: string): void;
  /** The next calls fail with this message (null: they work again). */
  fail(message: string | null): void;
  /** Reading this one process fails (null: it works again); `retryable` as the real adapter marks it. */
  failProcess(ocid: string, message: string | null, retryable?: boolean): void;
  calls: { list: number; get: number };
};

export function createFakeTenderFeed(): FakeTenderFeed {
  const processes = new Map<string, { json: unknown; changedAt: string }>();
  let failure: string | null = null;
  const broken = new Map<string, { message: string; retryable: boolean }>();
  const calls = { list: 0, get: 0 };
  return {
    source: "mtender",
    calls,
    put(ocid, json, changedAt) {
      processes.set(ocid, { json, changedAt: new Date(changedAt).toISOString() });
    },
    fail(message) {
      failure = message;
    },
    failProcess(ocid, message, retryable = true) {
      if (message === null) broken.delete(ocid);
      else broken.set(ocid, { message, retryable });
    },
    async listChanged(cursor: string): Promise<ChangedPage> {
      calls.list += 1;
      if (failure) throw new Error(failure);
      const after = new Date(cursor).getTime();
      const ids = [...processes]
        .map(([ocid, p]) => ({ ocid, changedAt: p.changedAt }))
        .filter((p) => new Date(p.changedAt).getTime() > after)
        .sort((a, b) => a.changedAt.localeCompare(b.changedAt))
        .slice(0, PAGE);
      return { ids, next: ids.at(-1)?.changedAt ?? cursor };
    },
    async getProcess(ocid: string): Promise<unknown> {
      calls.get += 1;
      if (failure) throw new Error(failure);
      const fault = broken.get(ocid);
      if (fault) throw Object.assign(new Error(fault.message), { retryable: fault.retryable });
      const found = processes.get(ocid);
      if (!found) throw new Error(`no process ${ocid}`);
      return structuredClone(found.json);
    },
  };
}
