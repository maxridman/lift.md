"use client";
import { useCallback, useSyncExternalStore } from "react";
import {
  createLocalStorageStore,
  DEFAULT_TABLE_PREFS,
  tablePrefsKey,
  type TablePrefs,
} from "@/platform/prefs";

/*
 * Per-table browser preferences (hidden columns), read through
 * useSyncExternalStore so the server render uses defaults and the client
 * switches to stored prefs without a hydration mismatch. Server-backed from M1.
 */
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: TablePrefs }>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith("table:")) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function read(tableId: string): TablePrefs | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(tablePrefsKey(tableId));
  } catch {
    return null;
  }
  if (raw === null) return null;
  const hit = cache.get(tableId);
  if (hit && hit.raw === raw) return hit.value;
  const value = createLocalStorageStore(window.localStorage).getTable(tableId);
  cache.set(tableId, { raw, value });
  return value;
}

export function useTablePrefs(tableId: string, defaultPrefs: TablePrefs) {
  const stored = useSyncExternalStore(
    subscribe,
    () => read(tableId),
    () => null,
  );
  const prefs = stored ?? defaultPrefs;
  const update = useCallback(
    (next: TablePrefs) => {
      createLocalStorageStore(window.localStorage).setTable(tableId, next);
      listeners.forEach((l) => l());
    },
    [tableId],
  );
  return [prefs, update] as const;
}

export { DEFAULT_TABLE_PREFS };
