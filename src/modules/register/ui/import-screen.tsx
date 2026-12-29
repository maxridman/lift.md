"use client";

import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  buttonVariants,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  FilePicker,
  PageHeader,
  StatusBadge,
  type StatusOf,
  useProblem,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { SHEET_ORDER, TEMPLATE } from "../engine/import-template";
import { ImportTabs } from "./import-tabs";
import { importBatchTableDef } from "./table-defs";

/** Serializable import row handed from the server page. */
export interface ImportBatchRowView {
  id: string;
  status: StatusOf<"importBatch">;
  createdAt: string;
  rowCount: number | null;
  errorCount: number | null;
}

const KEY_OF = {
  clients: "external_ref",
  buildings: "external_ref",
  elevators: "external_ref",
  contracts: "number",
  units: "contract_number + elevator_ref",
} as const;

export function ImportScreen({
  batches,
  maxBytes,
  uploadAction,
}: {
  batches: ImportBatchRowView[];
  maxBytes: number;
  uploadAction: (form: FormData) => Promise<ActionResult<{ batchId: string }>>;
}) {
  const t = useTranslations("register.import");
  const tn = useTranslations("nav");
  const tp = useTranslations("problems");
  const router = useRouter();
  const report = useProblem();
  const [state, setState] = useTableUrlState(importBatchTableDef);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = (next: File | null) => {
    setFile(next);
    if (next && next.size > maxBytes) setFileError(tp("file_too_large"));
    else if (next && !next.name.toLowerCase().endsWith(".xlsx"))
      setFileError(tp("file_type_not_allowed"));
    else setFileError(null);
  };

  const upload = async () => {
    if (!file || fileError) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const result = await uploadAction(form);
      if (!result.ok) {
        report(result.problem);
        return;
      }
      router.push(`/register/import/${result.data.batchId}`);
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<ImportBatchRowView>[] = [
    {
      id: "createdAt",
      header: t("uploadedAt"),
      card: "title",
      hideable: false,
      sortValue: (b) => b.createdAt,
      cell: (b) => <DateText value={b.createdAt} format="datetime" />,
    },
    {
      id: "status",
      header: t("outcome"),
      card: "badge",
      sortValue: (b) => statusLabel("importBatch", b.status),
      cell: (b) => <StatusBadge domain="importBatch" status={b.status} />,
    },
    {
      id: "rows",
      header: t("rows"),
      align: "end",
      sortValue: (b) => b.rowCount,
      cell: (b) => <span className="numeric">{b.rowCount ?? "—"}</span>,
    },
    {
      id: "errors",
      header: t("errors"),
      align: "end",
      sortValue: (b) => b.errorCount,
      cell: (b) => <span className="numeric">{b.errorCount ?? "—"}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupRegister") }, { label: t("title") }]}
        actions={
          <a
            href="/api/v1/imports/register/template"
            className={buttonVariants({ variant: "secondary" })}
            download
          >
            <Download aria-hidden="true" />
            {t("template")}
          </a>
        }
      />
      <ImportTabs value="excel" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("uploadTitle")}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void upload();
            }}
          >
            <FilePicker
              guideId="import.file"
              label={t("fileLabel")}
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              file={file}
              onPick={pick}
              error={fileError}
              disabled={busy}
              chooseLabel={t("chooseFile")}
              noFileLabel={t("noFile")}
              icon={<FileSpreadsheet aria-hidden="true" />}
            />
            <div>
              <Button
                data-guide="import.upload"
                type="submit"
                iconLeft={<Upload />}
                disabled={!file || Boolean(fileError) || busy}
                loading={busy}
              >
                {busy ? t("uploading") : t("upload")}
              </Button>
            </div>
          </form>
        </Card>
        <Card title={t("howTitle")}>
          <div className="flex flex-col gap-3 text-body text-text-muted">
            <p>{t("how1")}</p>
            <p>{t("how2")}</p>
            <p>{t("how3")}</p>
            <table className="w-full text-left text-label">
              <thead>
                <tr className="text-text">
                  <th className="py-1 pr-3 font-medium">{t("sheet")}</th>
                  <th className="py-1 pr-3 font-medium">{t("keyColumn")}</th>
                  <th className="py-1 font-medium">{t("requiredColumns")}</th>
                </tr>
              </thead>
              <tbody>
                {SHEET_ORDER.map((key) => (
                  <tr key={key} className="border-t border-border align-top">
                    <td className="py-1 pr-3 font-mono">{TEMPLATE[key].sheetName}</td>
                    <td className="py-1 pr-3 font-mono">{KEY_OF[key]}</td>
                    <td className="py-1 font-mono">
                      {TEMPLATE[key].columns
                        .filter((c) => c.required)
                        .map((c) => `${c.key}*`)
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <h2 className="text-card-title text-text">{t("recent")}</h2>
      <DataTable
        tableId="register-imports"
        label={t("recent")}
        columns={columns}
        rows={batches}
        getRowId={(b) => b.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(b) => `/register/import/${b.id}`}
        linkAs={Link}
        empty={{ title: t("empty") }}
      />
    </>
  );
}
