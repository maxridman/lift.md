/** "Contactor" or "Contactor +2": the first item and how many more (language-neutral). */
export function itemsSummary(firstItem: string | null, lineCount: number): string {
  const first = firstItem ?? "";
  return lineCount > 1 ? `${first} +${lineCount - 1}` : first;
}

/** The status tabs of the purchase request list (plain module: server pages import it). */
export const REQUEST_TABS = ["new", "ordered", "received", "cancelled"] as const;
export type RequestTab = (typeof REQUEST_TABS)[number];

/** "17.000000" -> "17", "1.500" -> "1.5". */
export function trimZeros(decimal: string): string {
  return decimal.includes(".") ? decimal.replace(/\.?0+$/, "") : decimal;
}
