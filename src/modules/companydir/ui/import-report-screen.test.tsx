import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider, type UploadTransport } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { SyncRunView, SyncStatus } from "../service/runs";
import { ImportReportScreen } from "./import-report-screen";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/company-register",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ADMIN = "0194f1c2-0000-7000-8000-0000000000aa";

const run = (over: Partial<SyncRunView> = {}): SyncRunView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  trigger: "schedule",
  phase: "done",
  active: false,
  requestedBy: null,
  requestedAt: "2026-12-08T04:00:00.000Z",
  startedAt: "2026-12-08T04:00:00.000Z",
  updatedAt: "2026-12-08T04:02:00.000Z",
  finishedAt: "2026-12-08T04:02:00.000Z",
  bytesDone: 0,
  bytesTotal: null,
  rowsRead: 304930,
  rowsApplied: 304930,
  rowsExpected: 304000,
  error: null,
  snapshotId: "0194f1c2-0000-7000-8000-0000000000ff",
  snapshotDate: "2026-12-07",
  rowsTotal: 304930,
  rowsNew: 120,
  rowsChanged: 431,
  rowsRemoved: 7,
  warnings: { leaders_unparsed: 56 },
  ...over,
});

const ok = async () => ({ ok: true as const, data: { status: "queued" } });

function renderScreen(
  status: SyncStatus,
  props: Partial<Parameters<typeof ImportReportScreen>[0]> = {},
) {
  return renderWithIntl(
    <ToastProvider>
      <ImportReportScreen
        status={status}
        names={{ [ADMIN]: "Max Admin" }}
        requestSync={vi.fn(ok)}
        requestUploadSync={vi.fn(ok)}
        {...props}
      />
    </ToastProvider>,
  );
}

describe("ImportReportScreen", () => {
  it("lists runs with outcome, counts, warnings and reasons", () => {
    const rejected = run({
      id: "0194f1c2-0000-7000-8000-000000000002",
      phase: "rejected",
      trigger: "manual",
      requestedBy: ADMIN,
      error: "row_count: 30 rows, last file 42",
      rowsTotal: null,
      warnings: {},
      requestedAt: "2026-12-09T04:00:00.000Z",
    });
    const unchanged = run({
      id: "0194f1c2-0000-7000-8000-000000000003",
      phase: "unchanged",
      rowsTotal: null,
      warnings: {},
      requestedAt: "2026-12-10T04:00:00.000Z",
    });
    renderScreen({ current: unchanged, runs: [unchanged, rejected, run()] });
    expect(screen.getAllByText("Done").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Unchanged").length).toBeGreaterThan(0);
    expect(screen.getAllByText("304930").length).toBeGreaterThan(0);
    expect(screen.getAllByText("leaders_unparsed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("row_count: 30 rows, last file 42").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Run by hand · Max Admin").length).toBeGreaterThan(0);
    // The last run's card: no new file.
    expect(screen.getByRole("heading", { name: "Last Import" })).toBeInTheDocument();
    expect(screen.getByText("No new file: the register is up to date.")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a queued request at once, with who asked, and blocks a second one", () => {
    const queued = run({
      phase: "queued",
      active: true,
      trigger: "manual",
      requestedBy: ADMIN,
      startedAt: null,
      finishedAt: null,
      snapshotId: null,
      snapshotDate: null,
      rowsRead: 0,
      rowsApplied: 0,
      rowsTotal: null,
      warnings: {},
    });
    renderScreen({ current: queued, runs: [queued] });
    const card = screen.getByRole("heading", { name: "Current Import" }).closest("section")!;
    expect(within(card).getByText(/Run by hand: requested by Max Admin at/)).toBeInTheDocument();
    expect(within(card).getByText("Waiting for the worker to start.")).toBeInTheDocument();
    expect(within(card).getByText(/Elapsed: /)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run Import Now" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Upload Register File" })).toBeDisabled();
  });

  it("shows companies saved against the last file's count while applying", () => {
    const applying = run({
      phase: "applying",
      active: true,
      finishedAt: null,
      rowsRead: 121000,
      rowsApplied: 120000,
      rowsExpected: 305000,
      rowsTotal: null,
      warnings: {},
    });
    renderScreen({ current: applying, runs: [applying] });
    expect(screen.getByText("Saving companies: 120 000 of ~305 000")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar", {
      name: /^Saving companies: 120.000 of ~305.000$/,
    });
    expect(bar).toHaveAttribute("aria-valuenow", "39");
    expect(screen.getByRole("button", { name: "Run Import Now" })).toBeDisabled();
  });

  it("shows the download progress in bytes", () => {
    const downloading = run({
      phase: "downloading",
      active: true,
      finishedAt: null,
      bytesDone: 10 * 1024 * 1024,
      bytesTotal: 40 * 1024 * 1024,
      rowsTotal: null,
    });
    renderScreen({ current: downloading, runs: [downloading] });
    expect(screen.getByRole("progressbar", { name: "Downloaded 10 MB of 40 MB" })).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
  });

  it("shows why a run failed", () => {
    const failed = run({
      phase: "failed",
      error: "download_failed: file too large",
      rowsTotal: null,
      warnings: {},
    });
    renderScreen({ current: failed, runs: [failed] });
    expect(screen.getByText("The import failed. Nothing was changed.")).toBeInTheDocument();
    expect(screen.getAllByText("download_failed: file too large").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Run Import Now" })).toBeEnabled();
  });

  it("requests a run on Run Import Now", async () => {
    const user = userEvent.setup();
    const requestSync = vi.fn(ok);
    renderScreen({ current: null, runs: [] }, { requestSync });
    expect(screen.getByText("No imports yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Import Now" }));
    await waitFor(() => expect(requestSync).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Import requested")).toBeInTheDocument();
  });

  it("uploads a register file and starts its import", async () => {
    const user = userEvent.setup();
    const requestUploadSync = vi.fn(ok);
    const transport: UploadTransport = {
      sha256: async () => "a".repeat(64),
      begin: async () => ({
        fileId: "0194f1c2-0000-7000-8000-0000000000f1",
        uploadUrl: "u",
        headers: {},
      }),
      put: async (_url, _file, _headers, onProgress) => onProgress(1),
      complete: async () => ({ status: "verified" }),
      status: async () => ({ status: "verified" }),
      wait: async () => undefined,
    };
    renderScreen({ current: null, runs: [] }, { requestUploadSync, uploadTransport: transport });
    await user.click(screen.getByRole("button", { name: "Upload Register File" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload Register File" });
    const start = within(dialog).getByRole("button", { name: "Start Import" });
    expect(start).toBeDisabled();
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["PK"], "company.xlsx"));
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    await waitFor(() =>
      expect(requestUploadSync).toHaveBeenCalledWith({
        fileId: "0194f1c2-0000-7000-8000-0000000000f1",
      }),
    );
    expect(await screen.findByText("File import requested")).toBeInTheDocument();
  });
});
