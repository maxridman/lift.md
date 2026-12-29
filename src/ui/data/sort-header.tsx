"use client";
/*
 * Sorting by a column heading, one look everywhere: DataTable's headings, and
 * plain tables or grids that keep their own markup (`useRowSort`).
 */
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { sortRows, type SortValue } from "./data-table/state/in-memory-query";

export type SortDirection = "ascending" | "descending" | "none";

export interface SortButtonProps {
  children: ReactNode;
  direction: SortDirection;
  /** The place among several sorted columns, shown when there is more than one. */
  rank?: number;
  align?: "start" | "end";
  /** Says the direction in words where no `aria-sort` can (a grid made of divs). */
  announce?: boolean;
  title?: string;
  onClick: (event: { shiftKey: boolean }) => void;
}

/** A heading's text that sorts on click. In a table its `th` carries `aria-sort`. */
export function SortButton({
  children,
  direction,
  rank,
  align,
  announce = false,
  title,
  onClick,
}: SortButtonProps) {
  const t = useTranslations("ui.table");
  const Arrow =
    direction === "none" ? ChevronsUpDown : direction === "descending" ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      title={title ?? t("sortHintSingle")}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-sm align-middle hover:text-text",
        align === "end" && "flex-row-reverse",
      )}
    >
      {children}
      <span
        className={cn(
          "inline-flex items-center",
          direction === "none" ? "text-text-subtle" : "text-text",
        )}
      >
        <Arrow aria-hidden="true" className="size-3.5" />
        {rank ? <span className="text-secondary numeric">{rank}</span> : null}
      </span>
      {announce && direction !== "none" ? (
        <span className="sr-only">{t(`sorted.${direction}`)}</span>
      ) : null}
    </button>
  );
}

type Sort<K extends string> = { id: K; desc: boolean } | null;

/** Ascending, then descending, then the list's own order. */
export function nextSort<K extends string>(now: Sort<K>, id: K): Sort<K> {
  if (now?.id !== id) return { id, desc: false };
  return now.desc ? null : { id, desc: true };
}

export function sortDirection(now: Sort<string>, id: string): SortDirection {
  if (now?.id !== id) return "none";
  return now.desc ? "descending" : "ascending";
}

/** Sorting for a short table with its own markup; the order isn't kept in the URL. */
export function useRowSort<T, K extends string>(
  rows: readonly T[],
  values: Record<K, (row: T) => SortValue>,
) {
  const [sort, setSort] = useState<Sort<K>>(null);
  const sorted = useMemo(
    () => sortRows(rows, sort ? [sort] : [], (id) => values[id as K]),
    [rows, sort, values],
  );
  /** Props of one column's `SortTh`. */
  const by = (id: K) => ({
    direction: sortDirection(sort, id),
    onSort: () => setSort((now) => nextSort(now, id)),
  });
  return { rows: sorted, by };
}

/** A `th` that sorts its column; spread `by("column")` of `useRowSort` into it. */
export function SortTh({
  children,
  direction,
  onSort,
  align,
  className,
}: {
  children: ReactNode;
  direction: SortDirection;
  onSort: () => void;
  align?: "start" | "end";
  className?: string;
}) {
  return (
    <th
      scope="col"
      aria-sort={direction}
      className={cn(align === "end" ? "text-end" : "text-start", className)}
    >
      <SortButton direction={direction} align={align} onClick={onSort}>
        {children}
      </SortButton>
    </th>
  );
}
