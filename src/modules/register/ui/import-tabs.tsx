"use client";

import { useTranslations } from "next-intl";

import { useRouter } from "@/i18n/navigation";
import { Tabs, usePermissions } from "@/ui";

type ImportTab = "excel" | "contractFiles";
const HREF: Record<ImportTab, string> = {
  excel: "/register/import",
  contractFiles: "/register/import/contract-files",
};

/** Register > Import: the Excel workbook and the bulk contract files (ADR-101), each for who may use it. */
export function ImportTabs({ value }: { value: ImportTab }) {
  const t = useTranslations("register.import");
  const router = useRouter();
  const permissions = usePermissions();
  const items = [
    ...(permissions.has("register.import")
      ? [{ value: "excel" as const, label: t("title"), content: null }]
      : []),
    ...(permissions.has("register.contract.files")
      ? [{ value: "contractFiles" as const, label: t("contractFiles.tab"), content: null }]
      : []),
  ];
  if (items.length < 2) return null;
  return (
    <Tabs<ImportTab>
      panels={false}
      value={value}
      onValueChange={(next) => router.push(HREF[next])}
      items={items}
    />
  );
}
