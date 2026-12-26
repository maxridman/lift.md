"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { PartSearchView } from "../service/part-search";

/** The window looks often at first, then less often, then stops. */
const FIRST_LOOK_MS = 1_000;
const SLOWEST_LOOK_MS = 4_000;
const GIVE_UP_MS = 8 * 60_000;

async function look(id: string): Promise<PartSearchView | null> {
  try {
    const response = await fetch(`/api/v1/procurement/part-searches/${id}`, {
      credentials: "same-origin",
    });
    return response.ok ? ((await response.json()) as PartSearchView) : null;
  } catch {
    // Offline for a moment: the next look may work.
    return null;
  }
}

/** A search, asked for again until it is finished. */
export function usePartSearch(started: PartSearchView) {
  const router = useRouter();
  const [search, setSearch] = useState(started);
  /** The window stopped waiting; the search itself may still finish. */
  const [tired, setTired] = useState(false);
  const { id, state } = search;
  const waiting = state === "pending" && !tired;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: number;
    const since = Date.now();
    const next = async (delay: number) => {
      const found = await look(id);
      if (stopped) return;
      if (found && found.state !== "pending") {
        // A search shared with another request keeps the item it was opened for here.
        setSearch((s) => ({ ...found, requestId: s.requestId, lineId: s.lineId }));
        router.refresh();
        return;
      }
      if (Date.now() - since > GIVE_UP_MS) return setTired(true);
      const wait = Math.min(delay * 1.4, SLOWEST_LOOK_MS);
      timer = window.setTimeout(() => void next(wait), wait);
    };
    timer = window.setTimeout(() => void next(FIRST_LOOK_MS), FIRST_LOOK_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [id, waiting, router]);
  return { search, tired, lookAgain: () => setTired(false) };
}
