"use client";
import { useCallback, useSyncExternalStore } from "react";
import {
  createLocalStorageStore,
  DEFAULT_TABLE_PREFS,
  tablePrefsKey,
  type TablePrefs,
} from "@/platform/prefs";
import { usePreferences } from "../../layout/preferences-context";

/*
 * Per-table preferences (hidden columns). On signed-in pages they come from
 * the user's stored preferences (PreferencesProvider) and are saved to the
 * database. Without a provider (the /ui-preview) they live in localStorage,
 * read through useSyncExternalStore so the server render uses defaults and the
 * client switches to stored prefs without a hydration mismatch.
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
  const server = usePreferences();
  const prefs = (server ? server.tablePrefs(tableId) : stored) ?? defaultPrefs;
  const setServer = server?.setTablePrefs;
  const update = useCallback(
    (next: TablePrefs) => {
      if (setServer) {
        setServer(tableId, next);
        return;
      }
      createLocalStorageStore(window.localStorage).setTable(tableId, next);
      listeners.forEach((l) => l());
    },
    [tableId, setServer],
  );
  return [prefs, update] as const;
}

export { DEFAULT_TABLE_PREFS };
