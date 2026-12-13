import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { QueryReport } from "../service/review";
import { QueriesScreen } from "./queries-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/servicing/queries",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ELEVATOR = "0193f1c2-0000-7000-8000-0000000000e1";
const report = (over: Partial<QueryReport> = {}): QueryReport => ({
  messageId: "0193f1c2-0000-7000-8000-0000000000c1",
  sentAt: new Date("2026-12-13T08:00:00Z"),
  kind: "voice",
  text: null,
  transcript: "Liftul de pe Ismail 12 s-a oprit, așteptăm piesa",
  chatTitle: "Maintenance team",
  privateChat: false,
  senderName: "Ion Rusu",
  target: { kind: "elevator", elevatorId: ELEVATOR },
  media: [
    { id: "m1", kind: "voice", fileId: "0193f1c2-0000-7000-8000-0000000000f1", status: "stored" },
    { id: "m2", kind: "photo", fileId: null, status: "pending" },
  ],
  suggestions: [
    {
      id: "0193f1c2-0000-7000-8000-0000000000d1",
      version: 1,
      targetKind: "elevator",
      kind: "idle_start",
      origin: "structurer",
      proposal: { reason: "awaiting_parts", summary: "Stopped, waiting for a part" },
    },
  ],
  ...over,
});

const reasons = [
  { value: "awaiting_parts", label: "Awaiting Parts" },
  { value: "breakdown", label: "Breakdown" },
];
const labels = {
  elevators: {
    [ELEVATOR]: { internalCode: "LFT-0012", address: "Ismail 12", clientName: "Asociatia 5" },
  },
  projects: {},
};

describe("QueriesScreen", () => {
  beforeEach(cleanup);

  it("shows a report with its lift, transcript, voice note and suggestion", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report()]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Maintenance Queries" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "LFT-0012" })).toBeInTheDocument();
    expect(screen.getByText(/Liftul de pe Ismail 12/)).toBeInTheDocument();
    expect(screen.getByLabelText("Voice note")).toHaveAttribute(
      "src",
      "/api/v1/files/0193f1c2-0000-7000-8000-0000000000f1",
    );
    expect(screen.getByText(/1 file not available yet/)).toBeInTheDocument();
    expect(screen.getByText("Lift stopped")).toBeInTheDocument();
    expect(screen.getByText("Awaiting Parts · Stopped, waiting for a part")).toBeInTheDocument();
  });

  it("confirms with the suggestion's values and rejects with a reason", async () => {
    const confirm = vi.fn().mockResolvedValue({ ok: true, data: { outcome: "confirmed" } });
    const reject = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report()]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm, reject }}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Confirm: Lift stopped");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Confirm" }).find((b) => dialog.contains(b))!,
    );
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0]![0]).toMatchObject({
      id: "0193f1c2-0000-7000-8000-0000000000d1",
      version: 1,
      idleReason: "awaiting_parts",
      text: "Stopped, waiting for a part",
    });

    cleanup();
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report()]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm, reject }}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    const reasonBox = await screen.findByRole("textbox", { name: /Reason/ });
    await userEvent.type(reasonBox, "Not our lift");
    const rejectDialog = reasonBox.closest("[role$=dialog]")!;
    await userEvent.click(
      screen.getAllByRole("button", { name: "Reject" }).find((b) => rejectDialog.contains(b))!,
    );
    await waitFor(() =>
      expect(reject).toHaveBeenCalledWith({
        id: "0193f1c2-0000-7000-8000-0000000000d1",
        version: 1,
        reason: "Not our lift",
      }),
    );
  });

  it("says when there is nothing to review", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="installation"
          reports={[]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Installation Queries" })).toBeInTheDocument();
    expect(screen.getByText("Nothing to review")).toBeInTheDocument();
  });
});
