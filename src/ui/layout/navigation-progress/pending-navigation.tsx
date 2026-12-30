"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "@/i18n/navigation";
import { onNavigationStart, type NavigationKind } from "@/platform/navigation-signal";
import { LOADING_STEPS, pagePath, type LoadingStep } from "./steps";

export interface PendingNavigation {
  id: number;
  href: string;
  /** Without the language, query and hash. */
  path: string;
  kind: NavigationKind;
  /** Only the query changes: a search, filter, sort or tab. */
  samePage: boolean;
}

interface NavigationState {
  pending: PendingNavigation | null;
  step: LoadingStep;
}

const IDLE: NavigationState = { pending: null, step: "none" };
const NavigationContext = createContext<NavigationState>(IDLE);

/** The page change that is running and how long it has taken; idle outside the provider. */
export function usePendingNavigation(): NavigationState {
  return useContext(NavigationContext);
}

/**
 * Follows every page change of the router. The value is optimistic state set
 * inside the router's own transition, so React drops it at the moment the new
 * page shows, also after a redirect, an error page or a newer click.
 */
export function PendingNavigationProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const shown = useRef(pathname);
  const lastId = useRef(0);
  const [pending, setPending] = useOptimistic<PendingNavigation | null>(null);
  const [reached, setReached] = useState<{ id: number; step: LoadingStep }>();

  useEffect(() => {
    shown.current = pathname;
  }, [pathname]);

  useEffect(
    () =>
      onNavigationStart((href, kind) => {
        const path = pagePath(href, window.location.href);
        lastId.current += 1;
        setPending({ id: lastId.current, href, path, kind, samePage: path === shown.current });
      }),
    [setPending],
  );

  const id = pending?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timers = LOADING_STEPS.map(({ step, afterMs }) =>
      setTimeout(() => setReached({ id, step }), afterMs),
    );
    return () => timers.forEach(clearTimeout);
  }, [id]);

  const step = reached && reached.id === id ? reached.step : "none";
  const value = useMemo(() => ({ pending, step }), [pending, step]);
  return <NavigationContext value={value}>{children}</NavigationContext>;
}
