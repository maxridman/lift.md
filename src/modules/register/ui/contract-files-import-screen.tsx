"use client";

import { FolderUp, Upload, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  announceSaved,
  Alert,
  Badge,
  type BadgeTone,
  browserTransport,
  Button,
  callAction,
  Card,
  cn,
  DataTable,
  type SortableColumn,
  FilterBar,
  PageHeader,
  runUpload,
  useFileDrop,
  useProblem,
  useTableUrlState,
} from "@/ui";

import type { ContractFilePreview, ContractFilePreviewRow } from "../service/contract-files";
import { CONTRACT_FILE_ACCEPT } from "./contract-files-card";
import { type BulkItemResult, runBulkContractUpload } from "./contract-files-bulk";
import { ImportTabs } from "./import-tabs";
import { contractFilesPreviewTableDef } from "./table-defs";

const PURPOSE = "register.contract_files";

type RowStatus = ContractFilePreviewRow["status"] | BulkItemResult;
interface PreviewRowView extends ContractFilePreviewRow {
  outcome: RowStatus;
}

const TONE: Record<RowStatus, BadgeTone> = {
  matched: "info",
  uploaded: "success",
  failed: "danger",
  already_attached: "neutral",
  unknown_number: "warning",
  ambiguous_number: "warning",
  no_number: "warning",
  duplicate_in_batch: "warning",
};

const NO_EVENTS = {
  onBegun: () => undefined,
  onProgress: () => undefined,
  onChecking: () => undefined,
};
/** At most this many names in one preview (the service refuses more). */
const MAX_FILES = 2000;

/** Waits, but ends at once when the run is stopped. */
function waitOrStop(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * Register > Import > Contract files (ADR-101, plan contract-files.plan.md):
 * drop the prepared folder's files, see which contract each one goes to,
 * then upload and attach the matched ones. Nothing is uploaded before the
 * user confirms; a file already on its contract is skipped, so dropping the
 * same folder again attaches nothing twice.
 */
export function ContractFilesImportScreen({
  preview,
  attach,
}: {
  preview: (input: { names: string[] }) => Promise<ActionResult<ContractFilePreview>>;
  attach: (input: {
    contractId: string;
    files: { fileId: string; signedCopy: boolean }[];
  }) => Promise<ActionResult<void>>;
}) {
  const t = useTranslations("register.import.contractFiles");
  const tn = useTranslations("nav");
  const tImport = useTranslations("register.import");
  const report = useProblem();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useTableUrlState(contractFilesPreviewTableDef);
  const [files, setFiles] = useState<File[]>([]);
  const [plan, setPlan] = useState<ContractFilePreview | null>(null);
  const [reading, setReading] = useState(false);
  const [results, setResults] = useState<ReadonlyMap<number, BulkItemResult>>(new Map());
  const [running, setRunning] = useState<AbortController | null>(null);
  const runRef = useRef<AbortController | null>(null);

  // Leaving the page stops the run; the files already uploaded are attached.
  useEffect(() => () => runRef.current?.abort(), []);
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const pick = async (picked: File[]) => {
    if (picked.length === 0) return;
    if (picked.length > MAX_FILES) {
      report({
        type: "about:blank",
        title: "too_many_files",
        status: 400,
        code: "contract_files_too_many",
        requestId: "",
      });
      return;
    }
    setFiles(picked);
    setPlan(null);
    setResults(new Map());
    setReading(true);
    try {
      const result = await callAction(() => preview({ names: picked.map((f) => f.name) }));
      if (!result.ok) report(result.problem);
      else setPlan(result.data);
    } finally {
      setReading(false);
    }
  };
  const drop = useFileDrop(({ files: dropped }) => void pick(dropped), {
    enabled: !running && !reading,
  });

  const matched = plan?.rows.filter((r) => r.status === "matched" && r.contractId) ?? [];
  const done = results.size;

  const start = async () => {
    const controller = new AbortController();
    runRef.current = controller;
    setRunning(controller);
    setResults(new Map());
    let saved = 0;
    try {
      await runBulkContractUpload(
        matched.map((r) => ({
          index: r.index,
          file: files[r.index]!,
          contractId: r.contractId!,
          signedCopy: r.signedCopy,
        })),
        {
          upload: async (file, signal) =>
            (await runUpload(browserTransport, file, PURPOSE, NO_EVENTS, signal)).fileId,
          attach: async (contractId, list) => {
            const result = await callAction(() => attach({ contractId, files: list }));
            if (result.ok) return "ok";
            return result.problem.status === 429 ? "rate_limited" : "failed";
          },
          wait: (ms) => waitOrStop(ms, controller.signal),
          onItem: (index, result) => {
            if (result === "uploaded") saved += 1;
            setResults((prev) => new Map(prev).set(index, result));
          },
        },
        controller.signal,
      );
      if (saved > 0 && !controller.signal.aborted) announceSaved();
    } finally {
      runRef.current = null;
      setRunning(null);
      router.refresh();
    }
  };

  const rows: PreviewRowView[] = (plan?.rows ?? []).map((r) => ({
    ...r,
    outcome: results.get(r.index) ?? r.status,
  }));
  const q = state.q.toLowerCase();
  const shown = rows.filter(
    (r) =>
      (state.filters.only !== "problems" ||
        (r.outcome !== "matched" && r.outcome !== "uploaded")) &&
      (q === "" || r.name.toLowerCase().includes(q)),
  );
  const uploaded = [...results.values()].filter((r) => r === "uploaded").length;
  const failed = [...results.values()].filter((r) => r === "failed").length;
  const finished = !running && done > 0;

  const columns: SortableColumn<PreviewRowView>[] = [
    {
      id: "file",
      header: t("columns.file"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.name,
      cell: (r) => <span className="block max-w-96 truncate">{r.name}</span>,
    },
    {
      id: "status",
      header: t("columns.status"),
      card: "badge",
      sortValue: (r) => t(`status.${r.outcome}`),
      cell: (r) => <Badge tone={TONE[r.outcome]}>{t(`status.${r.outcome}`)}</Badge>,
    },
    {
      id: "contract",
      header: t("columns.contract"),
      nowrap: true,
      sortValue: (r) => r.contractNumber ?? r.number,
      cell: (r) => <span className="numeric">{r.contractNumber ?? r.number ?? "—"}</span>,
    },
    {
      id: "client",
      header: t("columns.client"),
      card: "subtitle",
      sortValue: (r) => r.clientName,
      cell: (r) => <span className="block max-w-64 truncate">{r.clientName ?? "—"}</span>,
    },
    {
      id: "signed",
      header: t("columns.signed"),
      sortValue: (r) => r.signedCopy,
      cell: (r) => (r.signedCopy ? <Badge tone="success">{t("columns.signed")}</Badge> : null),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: tImport("title") },
          { label: t("tab") },
        ]}
      />
      <ImportTabs value="contractFiles" />
      <Card>
        <div
          {...drop.props}
          className={cn(
            "flex flex-col gap-3 rounded-md border border-dashed border-border p-card",
            drop.over && "border-primary bg-primary-subtle",
          )}
        >
          <p className="text-body text-text-muted">{t("description")}</p>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-hidden
            tabIndex={-1}
            accept={CONTRACT_FILE_ACCEPT}
            data-testid="contract-files-input"
            onChange={(event) => {
              const picked = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              void pick(picked);
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              iconLeft={<FolderUp />}
              disabled={Boolean(running) || reading}
              loading={reading}
              data-guide="contract-files.choose"
              onClick={() => input.current?.click()}
            >
              {plan ? t("again") : t("drop")}
            </Button>
            {reading ? (
              <span aria-live="polite" className="text-body text-text-muted">
                {t("reading", { count: files.length })}
              </span>
            ) : null}
          </div>
        </div>
      </Card>
      {plan ? (
        <>
          <Alert
            tone={plan.rows.length > matched.length ? "warning" : "info"}
            title={t("preview", {
              matched: matched.length,
              contracts: plan.contracts,
              skipped: plan.rows.length - matched.length,
            })}
            action={
              matched.length === 0 ? undefined : running ? (
                <Button variant="secondary" iconLeft={<X />} onClick={() => running.abort()}>
                  {t("stop")}
                </Button>
              ) : (
                <Button
                  iconLeft={<Upload />}
                  disabled={finished}
                  data-guide="contract-files.start"
                  onClick={() => void start()}
                >
                  {t("confirm", { count: matched.length })}
                </Button>
              )
            }
          >
            <span aria-live="polite">
              {running ? t("uploading", { done, total: matched.length }) : null}
              {finished ? (
                <>
                  {t("done", { count: uploaded })}
                  {failed > 0 ? ` · ${t("failed", { count: failed })}` : null}
                </>
              ) : null}
            </span>
          </Alert>
          <DataTable
            tableId="register-contract-files-preview"
            label={t("title")}
            columns={columns}
            rows={shown}
            getRowId={(r) => String(r.index)}
            state={state}
            onStateChange={setState}
            status="ready"
            rowTone={(r) => (TONE[r.outcome] === "warning" ? "warning" : undefined)}
            empty={{ title: t("noMatch") }}
            toolbar={
              <FilterBar
                state={state}
                onStateChange={setState}
                searchPlaceholder={t("search")}
                filters={[
                  {
                    id: "only",
                    label: t("columns.status"),
                    kind: "single",
                    options: [{ value: "problems", label: t("filter.problems") }],
                  },
                ]}
              />
            }
          />
        </>
      ) : null}
    </>
  );
}
