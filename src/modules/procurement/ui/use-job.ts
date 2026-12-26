"use client";

import { useEffect, useRef, useState } from "react";

/** A window looks often at first, then less often, then stops. */
const FIRST_LOOK_MS = 1_000;
const SLOWEST_LOOK_MS = 4_000;
const GIVE_UP_MS = 8 * 60_000;

interface Job {
  id: string;
  state: "pending" | "done" | "failed";
}

async function look<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(path, { credentials: "same-origin" });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    // Offline for a moment: the next look may work.
    return null;
  }
}

/** Work the worker does for a person, asked for again until it is finished. */
export function useJob<T extends Job>(started: T, path: string, onEnd: (ended: T) => void) {
  const [job, setJob] = useState(started);
  /** The window stopped waiting; the work itself may still finish. */
  const [tired, setTired] = useState(false);
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  });
  const waiting = job.state === "pending" && !tired;
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: number;
    const since = Date.now();
    const next = async (delay: number) => {
      const found = await look<T>(path);
      if (stopped) return;
      if (found && found.state !== "pending") {
        setJob(found);
        ended.current(found);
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
  }, [path, waiting]);
  return { job, tired, lookAgain: () => setTired(false) };
}
