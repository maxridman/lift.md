/** How a page change began: a link or router.push, router.replace, or Back and Forward. */
export type NavigationKind = "push" | "replace" | "traverse";

type Listener = (href: string, kind: NavigationKind) => void;

const listeners = new Set<Listener>();

/** Called by `src/instrumentation-client.ts` inside the router's own React transition. */
export function announceNavigation(href: string, kind: NavigationKind): void {
  for (const listener of listeners) listener(href, kind);
}

/** Tells `listener` about every page change that begins; returns how to stop. */
export function onNavigationStart(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
