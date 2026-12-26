"use client";

import { Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  FilePicker,
  MoneyText,
  PageHeader,
  StatusBadge,
  type StatusOf,
  useProblem,
  useTableUrlState,
} from "@/ui";

/** One import in the list (serializable; money as strings). */
export interface BankImportRowView {
  id: string;
  status: StatusOf<"bankImport">;
  createdAt: string;
  accountLabel: string | null;
  statementFrom: string | null;
  statementTo: string | null;
  creditTotalBani: string | null;
  debitTotalBani: string | null;
  newCount: number | null;
}

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

const money = (v: string | null) => (v === null ? "—" : <MoneyText bani={BigInt(v)} />);

/**
 * Bank statements (M3 phase 4): upload a FinComBank XML export, see recent
 * imports. Upload shows only with bank.import; the action checks again.
 */
export function BankImportsScreen({
  imports,
  canImport,
  maxBytes,
  uploadAction,
}: {
  imports: BankImportRowView[];
  canImport: boolean;
  maxBytes: number;
  uploadAction: (form: FormData) => Promise<ActionResult<{ importId: string }>>;
}) {
  const t = useTranslations("bank.imports");
  const tn = useTranslations("nav");
  const tp = useTranslations("problems");
  const router = useRouter();
  const report = useProblem();
  const [state, setState] = useTableUrlState(tableDef);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = (next: File | null) => {
    setFile(next);
    if (next && next.size > maxBytes) setFileError(tp("file_too_large"));
    else if (next && !next.name.toLowerCase().endsWith(".xml"))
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
      router.push(`/bank/imports/${result.data.importId}`);
    } finally {
      setBusy(false);
    }
  };

  const columns: DataTableColumn<BankImportRowView>[] = [
    {
      id: "createdAt",
      header: t("uploadedAt"),
      card: "title",
      hideable: false,
      cell: (r) => <DateText value={r.createdAt} format="datetime" />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (r) => <StatusBadge domain="bankImport" status={r.status} />,
    },
    {
      id: "account",
      header: t("account"),
      card: "subtitle",
      cell: (r) => r.accountLabel ?? "—",
    },
    {
      id: "period",
      header: t("period"),
      cell: (r) =>
        r.statementFrom && r.statementTo ? (
          <span>
            <DateText value={r.statementFrom} /> – <DateText value={r.statementTo} />
          </span>
        ) : (
          "—"
        ),
    },
    { id: "credits", header: t("credits"), align: "end", cell: (r) => money(r.creditTotalBani) },
    { id: "debits", header: t("debits"), align: "end", cell: (r) => money(r.debitTotalBani) },
    {
      id: "new",
      header: t("newLines"),
      align: "end",
      cell: (r) => <span className="numeric">{r.newCount ?? "—"}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBank") }, { label: t("title") }]}
      />
      {canImport ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t("uploadTitle")} data-guide="bank.upload">
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void upload();
              }}
            >
              <FilePicker
                label={t("fileLabel")}
                accept=".xml,application/xml,text/xml"
                file={file}
                onPick={pick}
                error={fileError}
                disabled={busy}
                chooseLabel={t("chooseFile")}
                noFileLabel={t("noFile")}
                guideId="bank.file"
              />
              <div>
                <Button
                  type="submit"
                  iconLeft={<Upload />}
                  disabled={!file || Boolean(fileError) || busy}
                  loading={busy}
                  data-guide="bank.upload-send"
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
            </div>
          </Card>
        </div>
      ) : null}
      <h2 className="text-card-title text-text">{t("recent")}</h2>
      <DataTable
        tableId="bank-imports"
        label={t("recent")}
        columns={columns}
        page={{ items: imports, nextCursor: null }}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(r) => `/bank/imports/${r.id}`}
        linkAs={Link}
        empty={{ title: t("empty") }}
      />
    </>
  );
}
