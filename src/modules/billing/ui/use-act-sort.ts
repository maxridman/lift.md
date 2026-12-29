"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { nextSort, type SortDirection, sortDirection, sortRows, type SortValue } from "@/ui";

import { gridRow, stoppedDays } from "../act-edits-model";
import type { ActView } from "../service/act-edits";
import type { ActEntry } from "./use-act-edits";

export type ActColumn = "act" | "number" | "type" | "elevators" | "stops" | "amount" | "status";
/** The order of the status column: what still needs the accountant comes first. */
const STATUS_ORDER = ["unchecked", "edited", "returned", "sent", "all"] as const;
export type ActStage = (typeof STATUS_ORDER)[number];

interface Sorted {
  id: ActColumn;
  desc: boolean;
  /** Each act's place when the heading was clicked. */
  place: ReadonlyMap<string, number>;
}

/**
 * Sorting of the act grid. The order is worked out at the click and then
 * stays: a row must not jump away while its price is being typed. Clicking
 * the heading again sorts by the new values.
 */
export function useActSort({
  acts,
  entries,
  clients,
  month,
  stateOf,
}: {
  acts: readonly ActView[];
  entries: Record<string, ActEntry>;
  clients: Record<string, string>;
  month: string;
  stateOf: (id: string) => ActStage;
}) {
  const t = useTranslations("billing.actEdits");
  const [sorted, setSorted] = useState<Sorted | null>(null);

  const valueOf =
    (column: ActColumn) =>
    (view: ActView): SortValue => {
      const { act, statementId } = view;
      const entry = entries[statementId]!;
      if (column === "status") return STATUS_ORDER.indexOf(stateOf(statementId));
      if (!act) return null;
      const row = gridRow(act, entry.edits);
      if (column === "act") return `${clients[view.clientId] ?? ""} ${row.number}`;
      if (column === "number") return row.number;
      if (column === "type") return t(`types.${row.type ?? "mixed"}`);
      if (column === "elevators") return row.elevators;
      if (column === "stops") return stoppedDays(act, row, view.lines, month);
      const { set } = entry;
      return BigInt(set && set.status !== "returned" ? set.netBani : act.netBani);
    };

  const by = (column: ActColumn): { direction: SortDirection; onClick: () => void } => ({
    direction: sortDirection(sorted, column),
    onClick: () => {
      const next = nextSort(sorted, column);
      if (!next) return setSorted(null);
      const order = sortRows(acts, [next], () => valueOf(column));
      setSorted({ ...next, place: new Map(order.map((a, i) => [a.statementId, i])) });
    },
  });

  /** An act that came after the click goes last. */
  const inOrder = sorted
    ? sortRows(acts, [{ id: sorted.id, desc: false }], () => (a) => sorted.place.get(a.statementId))
    : acts;
  return { inOrder, by };
}
