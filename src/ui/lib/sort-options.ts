/**
 * Choice lists of roles, types, kinds and statuses are shown in alphabetical
 * order of their translated label (Max 2026-12-12), whatever the language.
 */
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

export function sortByLabel<T extends { label: string }>(options: readonly T[]): T[] {
  return [...options].sort((a, b) => collator.compare(a.label, b.label));
}
