"use client";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MAX_NAV_SECTIONS,
  shellPrefsCookie,
  type Density,
  type ShellPrefs,
} from "@/platform/prefs";
import { usePreferences } from "./preferences-context";

interface ShellContextValue {
  prefs: ShellPrefs;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDensity: (density: Density) => void;
  /** Remembers that the user opened or folded a navigation section. */
  setNavSectionOpen: (sectionId: string, open: boolean) => void;
  permissions: ReadonlySet<string>;
}

const ShellContext = createContext<ShellContextValue | null>(null);

/**
 * Shell preferences and the permission set. The cookie is the first-paint
 * cache; signed-in pages also save to the database (PreferencesProvider).
 */
export function ShellProvider({
  initialPrefs,
  permissions,
  children,
}: {
  initialPrefs: ShellPrefs;
  permissions: readonly string[];
  children: ReactNode;
}) {
  const [prefs, setPrefs] = useState(initialPrefs);
  // The latest prefs, so two changes before a re-render don't overwrite each other.
  const latest = useRef(initialPrefs);
  const save = usePreferences()?.save;
  const update = useCallback(
    (patch: (current: ShellPrefs) => Partial<ShellPrefs>) => {
      const next = { ...latest.current, ...patch(latest.current) };
      latest.current = next;
      document.cookie = shellPrefsCookie(next);
      setPrefs(next);
      save?.({ kind: "shell", prefs: next });
    },
    [save],
  );
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const value = useMemo<ShellContextValue>(
    () => ({
      prefs,
      permissions: permissionSet,
      setSidebarCollapsed: (sidebarCollapsed) => update(() => ({ sidebarCollapsed })),
      setDensity: (density) => update(() => ({ density })),
      setNavSectionOpen: (sectionId, open) =>
        update((current) => ({
          navSections: withNavSection(current.navSections, sectionId, open),
        })),
    }),
    [prefs, permissionSet, update],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

/** The newest choice goes last; the oldest falls off past the cap. */
export function withNavSection(
  current: Readonly<Record<string, boolean>> | undefined,
  sectionId: string,
  open: boolean,
): Record<string, boolean> {
  const entries = Object.entries(current ?? {}).filter(([id]) => id !== sectionId);
  entries.push([sectionId, open]);
  return Object.fromEntries(entries.slice(-MAX_NAV_SECTIONS));
}

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <ShellProvider>");
  return ctx;
}

/** Density for tables outside a shell falls back to comfortable. */
export function useDensity(): Density {
  return useContext(ShellContext)?.prefs.density ?? "comfortable";
}

export function usePermissions(): ReadonlySet<string> {
  return useContext(ShellContext)?.permissions ?? EMPTY;
}
const EMPTY: ReadonlySet<string> = new Set();
