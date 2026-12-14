import type { ReceivableTypeRow } from "../db/receivables";

/** Plain module (no "use client") so server pages can call these too. */
type Translate = (key: string) => string;

/** The names migration 0076 seeds; while a built-in type keeps it, it is shown translated. */
const SEEDED: Record<string, string> = {
  maintenance: "Maintenance",
  installation: "Installation",
  project_contract: "Project Contract",
  office: "Office",
  other: "Other",
};

/** A type's name: a built-in one translated until renamed, the rest as typed. */
export function typeLabel(t: Translate, type: Pick<ReceivableTypeRow, "code" | "name">): string {
  return type.code && SEEDED[type.code] === type.name ? t(type.code) : type.name;
}

/** Types as options, sorted alphabetically (Max's UI rule); archived ones left out. */
export function typeOptions(t: Translate, types: readonly ReceivableTypeRow[], locale?: string) {
  return types
    .filter((x) => x.archivedAt === null)
    .map((x) => ({ value: x.id, label: typeLabel(t, x) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, locale));
}
