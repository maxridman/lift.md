"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, Card, FileList } from "@/ui";

import type { ContractFileView } from "../service/contract-files";

interface ContractRef {
  id: string;
  number: string;
  kind: string;
  status: string;
}

/**
 * The client page's "Contract documents" (ADR-101): each contract with its
 * files, signed copy first. A live maintenance contract without a file and a
 * draft contract not in the statements of works carry the orange badges
 * (Max, 2026-12-21); the colour is never the only signal.
 */
export function ClientContractFilesCard({
  contracts,
  files,
}: {
  contracts: readonly ContractRef[];
  files: readonly ContractFileView[];
}) {
  const t = useTranslations("register");
  if (contracts.length === 0) return null;
  return (
    <Card title={t("contractFiles.clientTitle")}>
      <ul className="flex flex-col divide-y divide-border px-card pt-2 pb-card">
        {contracts.map((contract) => {
          const own = files.filter((f) => f.contractId === contract.id);
          const live = contract.status !== "terminated";
          const missing = live && contract.kind === "servicing" && own.length === 0;
          return (
            <li key={contract.id} className="flex flex-col gap-1 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/register/contracts/${contract.id}`}
                  className="font-medium text-text numeric underline underline-offset-4 hover:text-primary"
                >
                  {t("contractFiles.contract", { number: contract.number })}
                </Link>
                {missing ? <Badge tone="warning">{t("paperwork.noFile")}</Badge> : null}
                {contract.status === "draft" ? (
                  <Badge tone="warning">{t("paperwork.notInActs")}</Badge>
                ) : null}
              </div>
              {own.length > 0 ? (
                <FileList
                  files={own.map((f) => ({
                    id: f.fileId,
                    name: f.signedCopy ? `${f.name} · ${t("contractFiles.signedCopy")}` : f.name,
                    mimeType: f.mimeType,
                    sizeBytes: f.sizeBytes,
                  }))}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
