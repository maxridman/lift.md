"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { callAction, useProblem } from "@/ui";

import { ACT_SAVE_BATCH, type ActEditInput } from "../act-edits";
import type { ActEditSetView, ActView, SavedActEdits } from "../service/act-edits";

/** How long after the last change the acts are saved, and when a failed request is tried again. */
const SAVE_AFTER_MS = 800;
const RETRY_AFTER_MS = 5_000;

export interface ActEntry {
  edits: ActEditInput[];
  comment: string;
  set: ActEditSetView | null;
  /** Typed, not yet on the server. */
  unsaved: boolean;
  /** Why the server refused the edits, and which one. */
  problem: { code: string; editId: string | null } | null;
}

export type SaveActEdits = (values: unknown) => Promise<ActionResult<SavedActEdits[]>>;

/** Someone else changed or sent this act: theirs is shown, not overwritten. */
const NOT_OURS = new Set(["act_edits_changed", "act_edits_sent"]);
/** The whole request failed and may pass later. */
const PASSING = new Set(["rate_limited", "network"]);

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

/** Fresh data from the server, except where something is still being typed. */
const merge = (acts: readonly ActView[], now: Entries): Entries =>
  Object.fromEntries(
    Object.entries(entriesOf(acts)).map(([id, entry]) => {
      const typed = now[id];
      return [id, typed?.unsaved ? typed : entry];
    }),
  );

/**
 * The edits of every act on the grid, saved by themselves (ADR-114). Requests
 * run one after another, each with many acts, so changing hundreds at once
 * stays far from the limit on requests. The newest list wins, and a refused
 * one stays on the screen with its reason until it is put right.
 */
export function useActEdits(acts: readonly ActView[], save: SaveActEdits) {
  const report = useProblem();
  const router = useRouter();
  const [stored, setStored] = useState<Entries>(() => entriesOf(acts));
  const [synced, setSynced] = useState(acts);
  let entries = stored;
  if (synced !== acts) {
    entries = merge(acts, stored);
    setSynced(acts);
    setStored(entries);
  }

  const latest = useRef(entries);
  useEffect(() => {
    latest.current = entries;
  }, [entries]);
  const waiting = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<void>>(Promise.resolve());

  const put = useCallback((id: string, change: (entry: ActEntry) => ActEntry) => {
    const entry = latest.current[id];
    if (!entry) return;
    latest.current = { ...latest.current, [id]: change(entry) };
    setStored(latest.current);
  }, []);

  /** Saves one batch; false when the request itself failed. */
  const saveBatch = useCallback(
    async (ids: readonly string[]): Promise<boolean> => {
      const typed = new Map(ids.map((id) => [id, latest.current[id]!]));
      const items = [...typed].map(([statementId, { edits, comment, set }]) => {
        const open = set && set.status !== "returned" ? set : null;
        return {
          statementId,
          setId: open?.id ?? null,
          version: open?.version ?? 0,
          edits,
          comment,
        };
      });
      const answer = await callAction(() => save({ items }));
      if (!answer.ok) {
        const { code } = answer.problem;
        for (const id of ids) {
          put(id, (now) => ({ ...now, problem: { code, editId: null } }));
          if (PASSING.has(code)) waiting.current.add(id);
        }
        return false;
      }
      let theirs: string | null = null;
      for (const { statementId: id, result } of answer.data) {
        const { edits, comment } = typed.get(id)!;
        put(id, (now) => {
          if ("code" in result) {
            if (!NOT_OURS.has(result.code)) return { ...now, problem: result };
            theirs = result.code;
            return { ...now, unsaved: false };
          }
          const saved = entryOf(result.set);
          const typedOn = now.edits !== edits || now.comment !== comment;
          // What was typed stays as typed: the server trims the note.
          return typedOn
            ? { ...now, set: saved.set, problem: null }
            : { ...saved, comment: saved.set ? now.comment : "" };
        });
      }
      if (theirs) {
        report({ type: "about:blank", title: theirs, status: 409, code: theirs, requestId: "" });
        router.refresh();
      }
      return true;
    },
    [put, report, router, save],
  );

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    running.current = running.current.then(async () => {
      while (waiting.current.size > 0) {
        const ids = [...waiting.current].slice(0, ACT_SAVE_BATCH);
        for (const id of ids) waiting.current.delete(id);
        const dirty = ids.filter((id) => latest.current[id]?.unsaved);
        if (dirty.length > 0 && !(await saveBatch(dirty))) return;
      }
    });
    return running.current;
  }, [saveBatch]);

  const schedule = useCallback(
    (id: string) => {
      waiting.current.add(id);
      clearTimeout(timer.current);
      const save = () =>
        void flush().then(() => {
          // Only a request that failed leaves something waiting.
          if (waiting.current.size > 0) timer.current = setTimeout(save, RETRY_AFTER_MS);
        });
      timer.current = setTimeout(save, SAVE_AFTER_MS);
    },
    [flush],
  );

  // Leaving the page saves what was typed last.
  const leave = useRef(flush);
  useEffect(() => {
    leave.current = flush;
  }, [flush]);
  useEffect(() => () => void leave.current(), []);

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

  /** Saves what is still waiting; true when every listed act (or every act) is saved. */
  const flushAll = useCallback(
    async (ids: readonly string[] = Object.keys(latest.current)): Promise<boolean> => {
      for (const id of ids) if (latest.current[id]?.unsaved) waiting.current.add(id);
      await flush();
      return ids.every((id) => !latest.current[id]?.unsaved);
    },
    [flush],
  );
  /** The open sets of the listed acts, as last saved. */
  const setsOf = useCallback(
    (ids: readonly string[]) =>
      ids.flatMap((id) => {
        const set = latest.current[id]?.set;
        return set ? [{ setId: set.id, version: set.version }] : [];
      }),
    [],
  );

  const unsaved = Object.values(entries).some((e) => e.unsaved);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  /** Refused edits: leaving the page would lose them. */
  const refused = Object.values(entries).some((e) => e.unsaved && e.problem);
  return { entries, change, setComment, replace, flushAll, setsOf, refused };
}
