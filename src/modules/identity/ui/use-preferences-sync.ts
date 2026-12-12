"use client";
import { useMemo } from "react";

import type { UserPreferences } from "@/platform/prefs";
import type { PreferencesSync } from "@/ui";

import {
  deleteViewAction,
  saveViewAction,
  setOwnLocaleAction,
  setShellPreferencesAction,
  setTablePreferencesAction,
  setThemePreferenceAction,
} from "../preference-actions";

/**
 * Connects the shell's preferences to the identity server actions. Saves are
 * fire-and-forget: the page already shows the change, and a lost preference
 * never blocks work. Saved views report their result, so the menu can say why.
 */
export function usePreferencesSync(initial: UserPreferences): PreferencesSync {
  return useMemo<PreferencesSync>(
    () => ({
      initial,
      save(change) {
        const run = () => {
          switch (change.kind) {
            case "shell":
              return setShellPreferencesAction(change.prefs);
            case "theme":
              return setThemePreferenceAction({ theme: change.theme });
            case "locale":
              return setOwnLocaleAction({ locale: change.locale });
            case "table":
              return setTablePreferencesAction({ tableId: change.tableId, prefs: change.prefs });
          }
        };
        void run().catch(() => undefined);
      },
      async saveView(tableId, view) {
        const result = await saveViewAction({ tableId, view }).catch(() => null);
        return result?.ok ? { ok: true } : { ok: false, code: result?.problem.code ?? "network" };
      },
      async deleteView(tableId, name) {
        const result = await deleteViewAction({ tableId, name }).catch(() => null);
        return result?.ok ? { ok: true } : { ok: false, code: result?.problem.code ?? "network" };
      },
    }),
    [initial],
  );
}
