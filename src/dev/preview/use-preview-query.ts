"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Page } from "@/platform/pagination";
import type { TableState } from "@/ui";
import { runQuery, simulateMode, type QuerySpec } from "./data-source";

/** Simulates a network round trip so screens show real loading/error/empty states. */
export function usePreviewQuery<T>(rows: readonly T[], state: TableState, spec: QuerySpec<T>) {
  const params = useSearchParams();
  const mode = simulateMode(params.toString());
  const [result, setResult] = useState<{ key: string; page?: Page<T>; error?: boolean }>({
    key: "",
  });
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([state, mode, attempt]);

  useEffect(() => {
    const id = setTimeout(
      () => {
        if (mode === "error") setResult({ key, error: true });
        else if (mode === "empty") setResult({ key, page: { items: [], nextCursor: null } });
        else setResult({ key, page: runQuery(rows, state, spec) });
      },
      mode === "slow" ? 2500 : 180,
    );
    return () => clearTimeout(id);
  }, [key, rows, state, spec, mode]);

  const status: "loading" | "error" | "ready" =
    result.key !== key ? "loading" : result.error ? "error" : "ready";
  return {
    status,
    page: result.key === key ? result.page : undefined,
    error: result.error ? { code: "preview.simulated_error", requestId: "req-7f3a2c" } : undefined,
    retry: () => setAttempt((a) => a + 1),
  };
}
