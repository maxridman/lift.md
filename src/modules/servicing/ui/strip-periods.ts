"use client";

import { useTranslations } from "next-intl";
import type { MonthStripPeriod } from "@/ui";
import type { BoardRow } from "../board";

/**
 * The month strip's stops with a hover hint (ADR-077, amended 2026-12-20): the
 * colour says only whether the days left billing, so the hint names the
 * reason and why the days are red or yellow.
 */
export function useStripPeriods(): (row: BoardRow) => MonthStripPeriod[] {
  const t = useTranslations("servicing");
  const reason = (r: string) => (t.has(`idleReasons.${r}`) ? t(`idleReasons.${r}` as never) : r);
  return (row) =>
    row.periods.map((p) => {
      const stop = row.stops.find((s) => s.id === p.stopId);
      let billing: string = t("board.hintBilled");
      if (p.excluded) billing = t("board.hintExcluded");
      // Red once confirmed only when it is set to leave billing.
      else if (stop?.status === "reported" && stop.affectsFee) billing = t("board.hintUnconfirmed");
      const hint = stop ? `${reason(stop.reason)} · ${billing}` : billing;
      return { fromDay: p.fromDay, toDay: p.toDay, excluded: p.excluded, hint };
    });
}
