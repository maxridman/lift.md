"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useTransition } from "react";
import {
  parseTableState,
  serializeTableState,
  type TableState,
  type TableStateDef,
} from "./state/table-state";

/**
 * Table state kept in the URL (shareable, survives reload and back/forward).
 * The third value is true while a server page fetches the new state.
 */
export function useTableUrlState(def: TableStateDef, prefix?: string) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const state = useMemo(
    () => parseTableState(new URLSearchParams(params.toString()), def, prefix),
    [params, def, prefix],
  );
  const setState = useCallback(
    (next: TableState) => {
      const qs = serializeTableState(
        next,
        def,
        prefix,
        new URLSearchParams(params.toString()),
      ).toString();
      startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [def, prefix, params, pathname, router],
  );
  return [state, setState, pending] as const;
}
