"use client";

import { useTranslations } from "next-intl";

import { Badge, type RowTone, sortByLabel } from "@/ui";

/**
 * The orange paperwork markers of the register lists (ADR-101, Max
 * 2026-12-21): a live maintenance contract without a file, and a draft
 * contract that is not in the statements of works. A badge always says why,
 * so the row's orange bar is never the only signal.
 */
export interface PaperworkFlags {
  contractFileMissing: boolean;
  draftContract: boolean;
}

export function paperworkTone(row: PaperworkFlags): RowTone | undefined {
  return row.contractFileMissing || row.draftContract ? "warning" : undefined;
}

export function PaperworkBadges({ row }: { row: PaperworkFlags }) {
  const t = useTranslations("register.paperwork");
  if (!row.contractFileMissing && !row.draftContract) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {row.draftContract ? (
        <Badge tone="warning" title={t("notInActsHint")}>
          {t("notInActs")}
        </Badge>
      ) : null}
      {row.contractFileMissing ? (
        <Badge tone="warning" title={t("noFileHint")}>
          {t("noFile")}
        </Badge>
      ) : null}
    </span>
  );
}

/** The FilterBar entry "Contract File": without a file, or not in the acts. */
export function usePaperworkFilter() {
  const t = useTranslations("register.paperwork");
  return {
    id: "paperwork",
    label: t("label"),
    kind: "single" as const,
    options: sortByLabel([
      { value: "no_file", label: t("noFile") },
      { value: "not_in_acts", label: t("notInActs") },
    ]),
  };
}
