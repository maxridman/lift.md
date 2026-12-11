"use client";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { shellPrefsCookie, type Density, type ShellPrefs } from "@/platform/prefs";

interface ShellContextValue {
  prefs: ShellPrefs;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDensity: (density: Density) => void;
  permissions: ReadonlySet<string>;
}

const ShellContext = createContext<ShellContextValue | null>(null);

/** Shell preferences (cookie, read by the server for the first render) and the permission set. */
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
  const update = useCallback((patch: Partial<ShellPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      document.cookie = shellPrefsCookie(next);
      return next;
    });
  }, []);
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const value = useMemo<ShellContextValue>(
    () => ({
      prefs,
      permissions: permissionSet,
      setSidebarCollapsed: (sidebarCollapsed) => update({ sidebarCollapsed }),
      setDensity: (density) => update({ density }),
    }),
    [prefs, permissionSet, update],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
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
