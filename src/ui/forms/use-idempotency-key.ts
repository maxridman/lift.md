"use client";

import { useCallback, useRef } from "react";

/** 128 random bits as hex; crypto.randomUUID needs a secure context, getRandomValues doesn't. */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A key for one submission of a form (docs/FRONTEND-ARCHITECTURE.md
 * section 4). Send it with the values to an action marked idempotent: a
 * double click or a retry after a lost response replays the first result
 * instead of running twice. Renew it after a success, so the next,
 * different submission gets its own key; keep it after a refusal, so a
 * retry of the same values stays the same request. The key is made on the
 * first submit, in the browser.
 */
export function useIdempotencyKey(): {
  withKey<V extends object>(values: V): V & { idempotencyKey: string };
  renew(): void;
} {
  const key = useRef<string | null>(null);
  const withKey = useCallback(<V extends object>(values: V) => {
    key.current ??= newKey();
    return { ...values, idempotencyKey: key.current };
  }, []);
  const renew = useCallback(() => {
    key.current = null;
  }, []);
  return { withKey, renew };
}
