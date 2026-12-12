"use client";
import { useTheme } from "next-themes";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Locale } from "@/i18n/routing";
import type { SavedView, ShellPrefs, TablePrefs, Theme, UserPreferences } from "@/platform/prefs";

/*
 * Server-backed preferences for signed-in pages (docs/FRONTEND-ARCHITECTURE.md
 * section 7). The page passes what the server stored plus functions that save;
 * the UI updates at once and saves in the background, so a failed save never
 * blocks the page (preferences are a convenience). Without this provider
 * (the /ui-preview) table prefs stay in localStorage and there are no saved views.
 */
export type PreferenceChange =
  | { kind: "shell"; prefs: ShellPrefs }
  | { kind: "theme"; theme: Theme }
  | { kind: "locale"; locale: Locale }
  | { kind: "table"; tableId: string; prefs: TablePrefs };

export type ViewResult = { ok: true } | { ok: false; code: string };

export interface PreferencesSync {
  initial: Pick<UserPreferences, "tables" | "views" | "theme">;
  save: (change: PreferenceChange) => void;
  saveView: (tableId: string, view: SavedView) => Promise<ViewResult>;
  deleteView: (tableId: string, name: string) => Promise<ViewResult>;
}

interface PreferencesContextValue {
  save: (change: PreferenceChange) => void;
  tablePrefs: (tableId: string) => TablePrefs | undefined;
  setTablePrefs: (tableId: string, prefs: TablePrefs) => void;
  views: (tableId: string) => readonly SavedView[];
  saveView: (tableId: string, view: SavedView) => Promise<ViewResult>;
  deleteView: (tableId: string, name: string) => Promise<ViewResult>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);
const NO_VIEWS: readonly SavedView[] = [];

export function PreferencesProvider({
  sync,
  children,
}: {
  sync: PreferencesSync;
  children: ReactNode;
}) {
  const [tables, setTables] = useState(sync.initial.tables);
  const [views, setViews] = useState(sync.initial.views);
  const { save } = sync;

  const setTablePrefs = useCallback(
    (tableId: string, prefs: TablePrefs) => {
      setTables((t) => ({ ...t, [tableId]: prefs }));
      save({ kind: "table", tableId, prefs });
    },
    [save],
  );
  const saveView = useCallback(
    async (tableId: string, view: SavedView) => {
      const result = await sync.saveView(tableId, view);
      if (result.ok) {
        setViews((all) => {
          const others = (all[tableId] ?? []).filter((v) => v.name !== view.name);
          const next = [...others, view].sort((a, b) => a.name.localeCompare(b.name));
          return { ...all, [tableId]: next };
        });
      }
      return result;
    },
    [sync],
  );
  const deleteView = useCallback(
    async (tableId: string, name: string) => {
      const result = await sync.deleteView(tableId, name);
      if (result.ok || result.code === "not_found") {
        setViews((all) => ({
          ...all,
          [tableId]: (all[tableId] ?? []).filter((v) => v.name !== name),
        }));
      }
      return result;
    },
    [sync],
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      save,
      tablePrefs: (id) => tables[id],
      setTablePrefs,
      views: (id) => views[id] ?? NO_VIEWS,
      saveView,
      deleteView,
    }),
    [save, tables, setTablePrefs, views, saveView, deleteView],
  );
  return (
    <PreferencesContext.Provider value={value}>
      <ThemeFromServer theme={sync.initial.theme} />
      {children}
    </PreferencesContext.Provider>
  );
}

/**
 * The theme is applied before paint from localStorage (next-themes). On a new
 * browser that is empty, so once mounted the stored theme replaces it.
 */
function ThemeFromServer({ theme }: { theme: Theme | null }) {
  const { theme: current, setTheme } = useTheme();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || current === undefined) return;
    done.current = true;
    if (theme && theme !== current) setTheme(theme);
  }, [theme, current, setTheme]);
  return null;
}

export function usePreferences(): PreferencesContextValue | null {
  return useContext(PreferencesContext);
}
