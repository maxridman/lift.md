/**
 * Route matching for the help registry (ADR-100): a page route is its folder
 * path without the locale, "[x]" standing for one path segment. Pure.
 */
function segments(path: string): string[] {
  return (path.split(/[?#]/, 1)[0] ?? "").split("/").filter(Boolean);
}

/** Whether a concrete path ("/register/elevators/abc") is the route "/register/elevators/[id]". */
export function routeMatches(route: string, path: string): boolean {
  const want = segments(route);
  const have = segments(path);
  if (want.length !== have.length) return false;
  return want.every((seg, i) => (seg.startsWith("[") && seg.endsWith("]")) || seg === have[i]);
}

/**
 * The first item whose routes match the path. A literal route wins over a
 * dynamic one ("/projects/tasks" over "/projects/[id]").
 */
export function findByRoute<T extends { routes: readonly string[] }>(
  items: readonly T[],
  path: string,
): T | null {
  let dynamic: T | null = null;
  for (const item of items) {
    for (const route of item.routes) {
      if (!routeMatches(route, path)) continue;
      if (!route.includes("[")) return item;
      dynamic ??= item;
    }
  }
  return dynamic;
}
