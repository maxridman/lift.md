import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ActEditInput } from "../act-edits";
import type { ActEditSetView, ActView, SavedActEdits } from "../service/act-edits";
import { type SaveActEdits, useActEdits } from "./use-act-edits";

const refresh = vi.fn();
const report = vi.fn();
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("next/navigation", () => {
  const router = { refresh: () => refresh() };
  return { useRouter: () => router };
});
vi.mock("@/ui", async (load) => ({
  ...(await load<typeof import("@/ui")>()),
  useProblem: () => report,
}));

type Item = { statementId: string; setId: string | null; version: number; edits: ActEditInput[] };
const number = (text: string): ActEditInput => ({ id: `e-${text}`, kind: "number", number: text });
const setOf = (item: Item, version = item.version + 1): ActEditSetView => ({
  id: `set-${item.statementId}`,
  status: "draft",
  version,
  edits: item.edits.map((edit) => ({ edit, old: {}, label: "", address: null })),
  comment: null,
  beforeTotalBani: "0",
  netBani: "0",
  totalBani: "0",
  sentAt: null,
  decidedAt: null,
  decisionNote: null,
});
const actsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ statementId: `s${i}`, set: null }) as ActView);

describe("saving the grid's edits", () => {
  const sent: Item[][] = [];
  const answers: ((items: Item[]) => Awaited<ReturnType<SaveActEdits>>)[] = [];
  const saved = (items: Item[]) => ({
    ok: true as const,
    data: items.map((i): SavedActEdits => ({
      statementId: i.statementId,
      result: { set: setOf(i) },
    })),
  });
  const failed = (code: string) => () => ({
    ok: false as const,
    problem: { type: "", title: code, status: 429, code, requestId: "" },
  });
  const save: SaveActEdits = async (values) => {
    const { items } = values as { items: Item[] };
    sent.push(items);
    return (answers.shift() ?? saved)(items);
  };
  const start = (n: number) => {
    const acts = actsOf(n);
    return renderHook((props: { acts: ActView[] }) => useActEdits(props.acts, save), {
      initialProps: { acts },
    });
  };
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers();
    sent.length = 0;
    answers.length = 0;
    refresh.mockClear();
    report.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("saves many acts in a few requests, one after another", async () => {
    const { result } = start(45);
    act(() => {
      for (let i = 0; i < 45; i++) result.current.change(`s${i}`, () => [number(`${i}`)]);
    });
    expect(sent).toHaveLength(0);
    await pass(800);
    expect(sent.map((items) => items.length)).toEqual([20, 20, 5]);
    expect(Object.values(result.current.entries).some((e) => e.unsaved)).toBe(false);
  });

  it("tries again by itself after too many requests, also when Send asked for the save", async () => {
    answers.push(failed("rate_limited"));
    const { result } = start(1);
    act(() => result.current.change("s0", () => [number("7")]));
    let done: boolean | undefined;
    await act(async () => {
      done = await result.current.flushAll(["s0"]);
    });
    expect(done).toBe(false);
    expect(result.current.entries.s0).toMatchObject({ unsaved: true });
    await pass(5_000);
    expect(sent).toHaveLength(2);
    expect(result.current.entries.s0).toMatchObject({ unsaved: false, problem: null });
  });

  it("keeps what was typed when only the answer of its own save was lost", async () => {
    let first: Item | undefined;
    answers.push((items) => {
      first = items[0];
      return failed("network")();
    });
    answers.push((items) => ({
      ok: true,
      data: [
        {
          statementId: items[0]!.statementId,
          result: { code: "act_edits_changed", editId: null, current: setOf(first!) },
        },
      ],
    }));
    const { result } = start(1);
    act(() => result.current.change("s0", () => [number("7")]));
    await pass(800);
    act(() => result.current.change("s0", () => [number("8")]));
    await pass(800);
    expect(sent[2]![0]).toMatchObject({ setId: "set-s0", version: 1, edits: [{ number: "8" }] });
    expect(result.current.entries.s0).toMatchObject({ unsaved: false, set: { version: 2 } });
    expect(report).not.toHaveBeenCalled();
  });

  it("gives way to a colleague's change", async () => {
    const theirs = setOf({ statementId: "s0", setId: null, version: 3, edits: [number("9")] });
    answers.push(() => ({
      ok: true,
      data: [
        {
          statementId: "s0",
          result: { code: "act_edits_changed", editId: null, current: theirs },
        },
      ],
    }));
    const { result } = start(1);
    act(() => result.current.change("s0", () => [number("7")]));
    await pass(800);
    expect(sent).toHaveLength(1);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ code: "act_edits_changed" }));
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a new act of the month at once and keeps a refused edit", async () => {
    answers.push((items) => ({
      ok: true,
      data: [
        { statementId: items[0]!.statementId, result: { code: "number_taken", editId: "e-7" } },
      ],
    }));
    const { result, rerender } = start(1);
    act(() => result.current.change("s0", () => [number("7")]));
    await pass(800);
    expect(result.current.refused).toBe(true);
    rerender({ acts: actsOf(2) });
    expect(result.current.entries.s1).toMatchObject({ edits: [] });
    expect(result.current.entries.s0).toMatchObject({
      unsaved: true,
      problem: { code: "number_taken", editId: "e-7" },
    });
  });
});
