import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { SnapshotView } from "../service/watch";
import { ImportReportScreen } from "./import-report-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/company-register",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const run = (over: Partial<SnapshotView> = {}): SnapshotView => ({
  id: "0194f1c2-0000-7000-8000-000000000001",
  snapshotDate: "2026-12-07",
  outcome: "applied",
  rowsTotal: 304930,
  rowsNew: 120,
  rowsChanged: 431,
  rowsRemoved: 7,
  warnings: { leaders_unparsed: 56 },
  rejectReason: null,
  manual: false,
  startedAt: "2026-12-08T04:00:00.000Z",
  finishedAt: "2026-12-08T04:02:00.000Z",
  ...over,
});

describe("ImportReportScreen", () => {
  it("lists runs with outcome, counts, warnings and reject reasons", () => {
    renderWithIntl(
      <ToastProvider>
        <ImportReportScreen
          snapshots={[
            run(),
            run({
              id: "0194f1c2-0000-7000-8000-000000000002",
              outcome: "rejected",
              rejectReason: "row_count: 30 rows, last file 42",
              rowsTotal: null,
              manual: true,
              startedAt: "2026-12-09T04:00:00.000Z",
            }),
          ]}
          requestSync={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Applied").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Rejected").length).toBeGreaterThan(0);
    expect(screen.getAllByText("304930").length).toBeGreaterThan(0);
    expect(screen.getAllByText("leaders_unparsed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("row_count: 30 rows, last file 42").length).toBeGreaterThan(0);
    expect(screen.getAllByText("By hand").length).toBeGreaterThan(0);
  });

  it("requests a run on Run Import Now", async () => {
    const user = userEvent.setup();
    const requestSync = vi.fn(async () => ({ ok: true as const, data: { status: "queued" } }));
    renderWithIntl(
      <ToastProvider>
        <ImportReportScreen snapshots={[]} requestSync={requestSync} />
      </ToastProvider>,
    );
    expect(screen.getByText("No imports yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Import Now" }));
    await waitFor(() => expect(requestSync).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Import requested")).toBeInTheDocument();
  });
});
