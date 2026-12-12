/*
 * In-memory data source for preview screens: the shared in-memory table query
 * over the fixtures, with an optional delay and simulated error
 * (`?simulate=error` / `?simulate=slow` on the page URL).
 */
import { previewMarker } from "./marker";

export { previewMarker };
export { countQuery, inList, runQuery, type QuerySpec } from "@/ui";

export function simulateMode(search: string): "error" | "slow" | "empty" | null {
  const m = new URLSearchParams(search).get("simulate");
  return m === "error" || m === "slow" || m === "empty" ? m : null;
}
