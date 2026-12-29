"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { callAction, useProblem } from "@/ui";

import type { ActEditInput } from "../act-edits";
import type { ActEditSetView, ActView } from "../service/act-edits";

/** How long after the last change an act is saved. */
const SAVE_AFTER_MS = 500;

export interface ActEntry {
  edits: ActEditInput[];
  comment: string;
  set: ActEditSetView | null;
  /** Typed, not yet on the server. */
  unsaved: boolean;
  /** Why the server refused the edits, and which one. */
  problem: { code: string; editId: string | null } | null;
}

export type SaveActEdits = (
  values: unknown,
) => Promise<ActionResult<{ set: ActEditSetView | null }>>;

const entryOf = (set: ActEditSetView | null): ActEntry => ({
  edits: set?.edits.map((e) => e.edit) ?? [],
  comment: set?.comment ?? "",
  set,
  unsaved: false,
  problem: null,
});
type Entries = Record<string, ActEntry>;
const entriesOf = (acts: readonly ActView[]): Entries =>
  Object.fromEntries(acts.map((a) => [a.statementId, entryOf(a.set)]));

/**
 * The edits of every act on the grid, saved by themselves (ADR-114): one save
 * per act at a time, the newest list wins, and a refused list stays on the
 * screen with its reason until it is put right.
 */
export function useActEdits(acts: readonly ActView[], save: SaveActEdits) {
  const report = useProblem();
  const router = useRouter();
  const [entries, setEntries] = useState<Entries>(() => entriesOf(acts));
  const [synced, setSynced] = useState(acts);
  // Fresh data from the server replaces everything that isn't being typed.
  if (synced !== acts) {
    setSynced(acts);
    const fresh = entriesOf(acts);
    setEntries((now) =>
      Object.fromEntries(
        Object.entries(fresh).map(([id, entry]) => [id, now[id]?.unsaved ? now[id] : entry]),
      ),
    );
  }

  const latest = useRef(entries);
  useEffect(() => {
    latest.current = entries;
  }, [entries]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const running = useRef(new Map<string, Promise<void>>());

  const put = useCallback((id: string, change: (entry: ActEntry) => ActEntry) => {
    const entry = latest.current[id];
    if (!entry) return;
    latest.current = { ...latest.current, [id]: change(entry) };
    setEntries(latest.current);
  }, []);

  const flush = useCallback(
    async (id: string): Promise<void> => {
      clearTimeout(timers.current.get(id));
      timers.current.delete(id);
      await running.current.get(id);
      const entry = latest.current[id];
      if (!entry?.unsaved) return;
      const { edits, comment, set } = entry;
      const version = set && set.status !== "returned" ? set.version : 0;
      const work = callAction(() => save({ statementId: id, version, edits, comment })).then(
        (result) => {
          put(id, (now) => {
            const typedOn = now.edits !== edits || now.comment !== comment;
            if (!result.ok) {
              const editId = result.problem.errors?.[0]?.path ?? null;
              return { ...now, problem: { code: result.problem.code, editId } };
            }
            const saved = entryOf(result.data.set);
            return typedOn ? { ...now, set: saved.set, problem: null } : saved;
          });
          if (!result.ok && result.problem.code === "act_edits_changed") {
            // Someone else changed this act: theirs is shown, not overwritten.
            put(id, (now) => ({ ...now, unsaved: false }));
            report(result.problem);
            router.refresh();
          }
        },
      );
      running.current.set(id, work);
      await work;
      if (running.current.get(id) === work) running.current.delete(id);
    },
    [put, report, router, save],
  );

  const schedule = useCallback(
    (id: string) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        setTimeout(() => void flush(id), SAVE_AFTER_MS),
      );
    },
    [flush],
  );

  const change = useCallback(
    (id: string, next: (edits: ActEditInput[]) => ActEditInput[]) => {
      put(id, (entry) => ({
        ...entry,
        edits: next(entry.edits),
        unsaved: true,
        problem: null,
      }));
      schedule(id);
    },
    [put, schedule],
  );

  const setComment = useCallback(
    (id: string, comment: string) => {
      put(id, (entry) => ({ ...entry, comment, unsaved: true }));
      schedule(id);
    },
    [put, schedule],
  );

  /** A set that changed on the server by another action (recalled, sent). */
  const replace = useCallback(
    (id: string, set: ActEditSetView | null) => put(id, () => entryOf(set)),
    [put],
  );

  /** Saves what is still waiting; true when every listed act is saved. */
  const flushAll = useCallback(
    async (ids: readonly string[]): Promise<boolean> => {
      await Promise.all(ids.map((id) => flush(id)));
      return ids.every((id) => !latest.current[id]?.unsaved);
    },
    [flush],
  );

  const unsaved = Object.values(entries).some((e) => e.unsaved);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return { entries, change, setComment, replace, flushAll };
}
