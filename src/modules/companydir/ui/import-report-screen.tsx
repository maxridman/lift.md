"use client";

import { Play, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatNumber } from "@/platform/money";
import {
  Alert,
  Button,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  Dialog,
  FileUploader,
  formatBytes,
  PageHeader,
  ProgressBar,
  type FilterSpec,
  filterRows,
  StatusBadge,
  type UploadTransport,
  useActionRunner,
  useRefreshWhile,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { SyncRunView, SyncStatus } from "../service/runs";

const tableDef = defineTableState({
  defaultSort: [{ id: "requestedAt", desc: true }],
  filters: {},
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

const spec: FilterSpec<SyncRunView> = {
  search: (r) => `${r.snapshotDate ?? ""} ${r.phase} ${r.trigger} ${r.error ?? ""}`,
  filter: {},
};

/** The purpose `POST /api/v1/uploads` knows for register files (companydir REGISTER_FILES). */
export const REGISTER_UPLOAD_PURPOSE = "companydir.register";
const XLSX_ACCEPT = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** An import of the whole register takes minutes: keep refreshing for up to an hour. */
const POLL_BUDGET_MS = 60 * 60_000;

function elapsedText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A second-by-second clock while a run is active (elapsed time). */
function useClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** The run queued or working now (or the last one): phase, progress, elapsed time. */
function CurrentRun({ run, names }: { run: SyncRunView; names: Record<string, string> }) {
  const t = useTranslations("companydir.imports");
  const clock = useClock(run.active);
  const num = (n: number) => formatNumber(n);
  const who = run.requestedBy ? (names[run.requestedBy] ?? t("someone")) : t("theSchedule");
  const from = new Date(run.startedAt ?? run.requestedAt).getTime();
  const to = run.finishedAt ? new Date(run.finishedAt).getTime() : clock;

  let detail: React.ReactNode = null;
  if (run.phase === "downloading") {
    const fraction = run.bytesTotal ? run.bytesDone / run.bytesTotal : 0;
    const text = run.bytesTotal
      ? t("progressBytes", { done: formatBytes(run.bytesDone), total: formatBytes(run.bytesTotal) })
      : t("progressBytesOnly", { done: formatBytes(run.bytesDone) });
    detail = (
      <>
        <p className="text-body text-text">{text}</p>
        {run.bytesTotal ? <ProgressBar label={text} value={fraction} /> : null}
      </>
    );
  } else if (run.phase === "applying" || run.phase === "reading") {
    const expected = run.rowsExpected;
    const text = expected
      ? t("progressRows", { done: num(run.rowsApplied), total: num(expected) })
      : t("progressRowsOnly", { done: num(run.rowsApplied) });
    detail = (
      <>
        <p className="text-body text-text">{text}</p>
        {expected ? (
          <ProgressBar label={text} value={Math.min(run.rowsApplied / expected, 0.99)} />
        ) : null}
      </>
    );
  } else if (run.phase === "done" && run.rowsTotal !== null) {
    detail = (
      <p className="text-body text-text">
        {t("doneSummary", {
          total: num(run.rowsTotal),
          created: num(run.rowsNew ?? 0),
          changed: num(run.rowsChanged ?? 0),
          removed: num(run.rowsRemoved ?? 0),
        })}
      </p>
    );
  }

  return (
    <Card
      title={run.active ? t("currentRun") : t("lastRun")}
      actions={<StatusBadge domain="registerSync" status={run.phase} />}
    >
      <div className="flex flex-col gap-3" aria-live="polite">
        <p className="text-body text-text-muted">
          {t.rich("requested", {
            who,
            trigger: t(`triggers.${run.trigger}`),
            when: () => <DateText value={run.requestedAt} format="datetime" />,
          })}
        </p>
        <p className="text-body text-text">{t(`phaseHint.${run.phase}`)}</p>
        {detail}
        {run.error ? (
          <p className="text-body text-text">
            {t("reason")}: <span className="font-mono">{run.error}</span>
          </p>
        ) : null}
        {run.snapshotDate && !run.active ? (
          <p className="text-body text-text-muted">
            {t("registerOf")} <DateText value={run.snapshotDate} />
          </p>
        ) : null}
        <p className="text-body text-text-muted">
          {t("elapsed", { time: elapsedText(to - from) })}
        </p>
      </div>
    </Card>
  );
}

/**
 * The state-register import page (companydir.sync, ADR-062): the current run
 * with its phase and progress (refreshed while it works), "Run Import Now",
 * "Upload Register File", and every run with its outcome and reason.
 */
export function ImportReportScreen({
  status,
  names = {},
  requestSync,
  requestUploadSync,
  uploadTransport,
}: {
  status: SyncStatus;
  /** Who requested each run, by user id (left out without audit.read). */
  names?: Record<string, string>;
  requestSync: () => Promise<ActionResult<unknown>>;
  requestUploadSync: (input: { fileId: string }) => Promise<ActionResult<unknown>>;
  uploadTransport?: UploadTransport;
}) {
  const t = useTranslations("companydir.imports");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [busy, setBusy] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean }>({
    fileIds: [],
    busy: false,
  });
  const current = status.current;
  const active = current?.active ?? false;
  const slow = useRefreshWhile(active, { budgetMs: POLL_BUDGET_MS });
  const found = filterRows(status.runs, state, spec);
  const count = (n: number | null) => (n === null ? "—" : <span className="numeric">{n}</span>);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<SyncRunView>[] = [
    {
      id: "requestedAt",
      header: t("startedAt"),
      nowrap: true,
      card: "title",
      hideable: false,
      sortValue: (r) => r.requestedAt,
      cell: (r) => <DateText value={r.requestedAt} format="datetime" />,
    },
    {
      id: "outcome",
      header: t("outcome"),
      card: "badge",
      sortValue: (r) => statusLabel("registerSync", r.phase),
      cell: (r) => <StatusBadge domain="registerSync" status={r.phase} />,
    },
    {
      id: "trigger",
      header: t("trigger"),
      sortValue: (r) => t(`triggers.${r.trigger}`),
      cell: (r) =>
        r.requestedBy && names[r.requestedBy]
          ? `${t(`triggers.${r.trigger}`)} · ${names[r.requestedBy]}`
          : t(`triggers.${r.trigger}`),
    },
    {
      id: "snapshotDate",
      header: t("snapshotDate"),
      nowrap: true,
      card: "subtitle",
      sortValue: (r) => r.snapshotDate,
      cell: (r) => (r.snapshotDate ? <DateText value={r.snapshotDate} /> : "—"),
    },
    {
      id: "rowsTotal",
      header: t("rowsTotal"),
      align: "end",
      sortValue: (r) => r.rowsTotal,
      cell: (r) => count(r.rowsTotal),
    },
    {
      id: "rowsNew",
      header: t("rowsNew"),
      align: "end",
      sortValue: (r) => r.rowsNew,
      cell: (r) => count(r.rowsNew),
    },
    {
      id: "rowsChanged",
      header: t("rowsChanged"),
      align: "end",
      sortValue: (r) => r.rowsChanged,
      cell: (r) => count(r.rowsChanged),
    },
    {
      id: "rowsRemoved",
      header: t("rowsRemoved"),
      align: "end",
      sortValue: (r) => r.rowsRemoved,
      cell: (r) => count(r.rowsRemoved),
    },
    {
      id: "warnings",
      header: t("warnings"),
      sortValue: (r) => r.error ?? Object.keys(r.warnings).join(" "),
      cell: (r) => {
        if (r.error) return <span className="text-warning">{r.error}</span>;
        const entries = Object.entries(r.warnings);
        if (entries.length === 0) return "—";
        return (
          <ul className="flex flex-col gap-0.5">
            {entries.map(([code, n]) => (
              <li key={code}>
                <span className="font-mono">{code}</span>: <span className="numeric">{n}</span>
              </li>
            ))}
          </ul>
        );
      },
    },
  ];

  const start = async () => {
    setBusy(true);
    try {
      await run(requestSync, t("queued"));
    } catch {
      // reported by the runner
    } finally {
      setBusy(false);
    }
  };

  const fileId = upload.fileIds[0];
  const startUpload = async () => {
    if (!fileId) return;
    setBusy(true);
    try {
      await run(() => requestUploadSync({ fileId }), t("uploadQueued"));
      setUploadOpen(false);
      setUpload({ fileIds: [], busy: false });
    } catch {
      // reported by the runner
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <>
            <Button
              data-guide="company-register.upload"
              variant="secondary"
              iconLeft={<Upload />}
              disabled={active}
              onClick={() => setUploadOpen(true)}
            >
              {t("upload")}
            </Button>
            <Button
              data-guide="company-register.run"
              iconLeft={<Play />}
              loading={busy && !uploadOpen}
              disabled={active}
              onClick={() => void start()}
            >
              {t("runNow")}
            </Button>
          </>
        }
      />
      {current ? <CurrentRun run={current} names={names} /> : null}
      {active ? null : <Alert tone="info">{t("runNowHint")}</Alert>}
      {slow ? <Alert tone="info">{t("slow")}</Alert> : null}
      <Dialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        title={t("uploadTitle")}
        description={t("uploadDescription")}
        footer={
          <Button
            data-guide="company-register.start"
            iconLeft={<Play />}
            loading={busy}
            disabled={!fileId || upload.busy || active}
            onClick={() => void startUpload()}
          >
            {t("uploadStart")}
          </Button>
        }
      >
        <FileUploader
          purpose={REGISTER_UPLOAD_PURPOSE}
          accept={XLSX_ACCEPT}
          maxFiles={1}
          label={t("uploadLabel")}
          hint={t("uploadHint")}
          onChange={setUpload}
          transport={uploadTransport}
        />
      </Dialog>
      <DataTable
        tableId="companydir-imports"
        label={t("history")}
        columns={columns}
        rows={found}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
    </>
  );
}
