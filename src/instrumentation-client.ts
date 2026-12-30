import { announceNavigation, type NavigationKind } from "@/platform/navigation-signal";

/** Next.js calls this when a page change begins; the loading bar and window listen (ADR-121). */
export function onRouterTransitionStart(href: string, kind: NavigationKind): void {
  announceNavigation(href, kind);
}
