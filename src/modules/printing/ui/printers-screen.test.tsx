import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { previewZpl } from "../engine/zpl-preview";
import type { PrintJobWithPreview } from "../service/jobs";
import type { PrinterView } from "../service/printers";
import { PrintersScreen } from "./printers-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/printers",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ZEBRA = "0194f1c2-0000-7000-8000-0000000000b1";
const DEMO = "0194f1c2-0000-7000-8000-0000000000b2";

const printers: PrinterView[] = [
  {
    id: ZEBRA,
    name: "Office ZD421t",
    kind: "zebra",
    serial: "52J000000001",
    enabled: true,
    status: "error",
    statusDetail: "paper_out",
    demoState: null,
    lastSeenAt: "2026-12-14T08:00:00Z",
  },
  {
    id: DEMO,
    name: "Demo Printer ZD421t",
    kind: "demo",
    serial: "DEMO-ZD421T",
    enabled: true,
    status: "online",
    statusDetail: null,
    demoState: "ready",
    lastSeenAt: "2026-12-14T08:00:00Z",
  },
];

const zpl =
  "^XA^PW560^LL256^FO16,26^BQN,2,7^FDMA,https://qr.lift.md/e/abcdefghijklmnop^FS^FO240,22^A0N,40,40^FDL-000123^FS^XZ";

const jobs: PrintJobWithPreview[] = [
  {
    id: "0194f1c2-0000-7000-8000-0000000000c1",
    printerId: DEMO,
    sourceModule: "register.qr",
    labelCount: 1,
    status: "done",
    errorCode: null,
    requestedBy: "u",
    createdAt: "2026-12-14T08:00:00Z",
    finishedAt: "2026-12-14T08:00:02Z",
    preview: previewZpl(zpl),
  },
  {
    id: "0194f1c2-0000-7000-8000-0000000000c2",
    printerId: ZEBRA,
    sourceModule: "register.qr",
    labelCount: 12,
    status: "queued",
    errorCode: null,
    requestedBy: "u",
    createdAt: "2026-12-14T08:01:00Z",
    finishedAt: null,
    preview: null,
  },
];

const ok = (data: unknown = null) => vi.fn().mockResolvedValue({ ok: true, data });
const actions = (over: Record<string, ReturnType<typeof ok>> = {}) => ({
  add: ok(),
  addDemo: ok(),
  update: ok(),
  rotate: ok(),
  testPrint: ok(),
  cancel: ok(),
  ...over,
});

describe("PrintersScreen", () => {
  beforeEach(cleanup);

  it("shows each printer's state, its problem and the demo printer's picker", () => {
    renderWithIntl(
      <ToastProvider>
        <PrintersScreen printers={printers} jobs={[]} setupUrl={null} actions={actions()} />
      </ToastProvider>,
    );
    expect(screen.getByText("Needs Attention")).toBeInTheDocument();
    expect(screen.getByText("Out of labels")).toBeInTheDocument();
    expect(screen.getByLabelText("Demo printer state")).toBeInTheDocument();
    // One demo printer at most: no second "Add Demo Printer".
    expect(screen.queryByRole("button", { name: "Add Demo Printer" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "New Secret" })).toHaveLength(1);
  });

  it("draws what the demo printer printed and cancels a waiting job", async () => {
    const cancel = ok();
    renderWithIntl(
      <ToastProvider>
        <PrintersScreen
          printers={printers}
          jobs={jobs}
          setupUrl="wss://print.lift.md/weblink"
          actions={actions({ cancel })}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("img", { name: "Printed label 1" })).toBeInTheDocument();
    expect(screen.getByText("L-000123")).toBeInTheDocument();
    expect(screen.getByText("12 stickers")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledWith({ id: jobs[1]!.id });
  });

  it("shows a new printer's secret once, with its login", async () => {
    const add = ok({ id: ZEBRA, serial: "52J000000009", secret: "s".repeat(43) });
    renderWithIntl(
      <ToastProvider>
        <PrintersScreen
          printers={[]}
          jobs={[]}
          setupUrl="wss://print.lift.md/weblink"
          actions={actions({ add })}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("No printers yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add Printer" }));
    await userEvent.type(screen.getByLabelText(/^Name/), "Office");
    await userEvent.type(screen.getByLabelText(/^Serial Number/), "52J000000009");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByDisplayValue("s".repeat(43))).toBeInTheDocument();
    expect(screen.getByText(/user name 52J000000009/)).toBeInTheDocument();
    expect(screen.getByText(/wss:\/\/print.lift.md\/weblink/)).toBeInTheDocument();
  });
});
