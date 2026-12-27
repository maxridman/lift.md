"use client";

import { useSyncExternalStore } from "react";

export type FilesLayout = "list" | "grid";

/** A per-browser choice of looks, so it stays out of the stored preferences. */
const KEY = "files:layout";
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function read(): FilesLayout {
  try {
    return window.localStorage.getItem(KEY) === "grid" ? "grid" : "list";
  } catch {
    // Storage is blocked (private window): the default.
    return "list";
  }
}

function write(layout: FilesLayout) {
  try {
    window.localStorage.setItem(KEY, layout);
  } catch {
    // Storage is blocked: the choice can't be kept, and the list stays.
  }
  listeners.forEach((cb) => cb());
}

/** List or tiles in Files, remembered in this browser. */
export function useFilesLayout(): [FilesLayout, (layout: FilesLayout) => void] {
  return [useSyncExternalStore(subscribe, read, () => "list" as const), write];
}
