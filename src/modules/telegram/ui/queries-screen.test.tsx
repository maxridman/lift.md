import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { QueryReport } from "../service/review";
import { fieldsFor, QueriesScreen } from "./queries-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/servicing/queries",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const SENT = { sentAt: new Date("2026-12-13T08:00:00Z"), senderName: "Ion Rusu" };
const ELEVATOR = "0193f1c2-0000-7000-8000-0000000000e1";
const report = (over: Partial<QueryReport> = {}): QueryReport => ({
  messageId: "0193f1c2-0000-7000-8000-0000000000c1",
  visitId: null,
  entries: [],
  sentAt: new Date("2026-12-13T08:00:00Z"),
  kind: "voice",
  text: null,
  transcript: "Liftul de pe Ismail 12 s-a oprit, așteptăm piesa",
  chatTitle: "Maintenance team",
  privateChat: false,
  senderName: "Ion Rusu",
  target: { kind: "elevator", elevatorId: ELEVATOR },
  media: [
    {
      id: "m1",
      kind: "voice",
      fileId: "0193f1c2-0000-7000-8000-0000000000f1",
      status: "stored",
      ...SENT,
    },
    { id: "m2", kind: "photo", fileId: null, status: "pending", ...SENT },
  ],
  suggestions: [
    {
      id: "0193f1c2-0000-7000-8000-0000000000d1",
      version: 1,
      targetKind: "elevator",
      kind: "idle_start",
      origin: "structurer",
      proposal: { reason: "awaiting_parts", summary: "Stopped, waiting for a part" },
      blocksLaunch: null,
    },
  ],
  questions: [],
  tasks: [],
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
    expect(screen.getByLabelText("Voice note from Ion Rusu")).toHaveAttribute(
      "src",
      "/api/v1/files/0193f1c2-0000-7000-8000-0000000000f1",
    );
    expect(screen.getByText(/1 file not available yet/)).toBeInTheDocument();
    expect(screen.getByText("Lift stopped")).toBeInTheDocument();
    expect(screen.getByText("Awaiting Parts · Stopped, waiting for a part")).toBeInTheDocument();
  });

  it("shows photos and videos on the card and opens them in place", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[
            report({
              media: [
                {
                  id: "p1",
                  kind: "photo",
                  fileId: "0193f1c2-0000-7000-8000-0000000000a1",
                  status: "stored",
                  ...SENT,
                },
                {
                  id: "v1",
                  kind: "video",
                  fileId: "0193f1c2-0000-7000-8000-0000000000a2",
                  status: "stored",
                  ...SENT,
                },
                {
                  id: "d1",
                  kind: "document",
                  fileId: "0193f1c2-0000-7000-8000-0000000000a3",
                  status: "stored",
                  ...SENT,
                },
              ],
            }),
          ]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("img", { name: "Photo 1" })).toHaveAttribute(
      "src",
      "/api/v1/files/0193f1c2-0000-7000-8000-0000000000a1",
    );
    // No new-tab links for the photo or the video.
    expect(document.querySelector("a[href$='0000000000a1'], a[href$='0000000000a2']")).toBeNull();
    // Other files stay a download link.
    expect(screen.getByRole("link", { name: "File" })).toHaveAttribute(
      "href",
      "/api/v1/files/0193f1c2-0000-7000-8000-0000000000a3",
    );
    await user.click(screen.getByRole("button", { name: "View Video 1" }));
    const viewer = await screen.findByRole("dialog", { name: "Video 1" });
    expect(viewer.querySelector("video")).toHaveAttribute(
      "src",
      "/api/v1/files/0193f1c2-0000-7000-8000-0000000000a2",
    );
  });

  it("corrects and confirms one chip with the suggestion's values, and its × rejects with a reason", async () => {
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
    await userEvent.click(screen.getByRole("button", { name: /^Lift stopped/ }));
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
    await userEvent.click(screen.getByRole("button", { name: "Remove Lift stopped" }));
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

  it("shows one card per lift with every report's chips, and Resolved applies them all (CRM revision 1, remark 7)", async () => {
    const resolve = vi.fn().mockResolvedValue({ ok: true, data: { confirmed: 2 } });
    const later = report({
      messageId: "0193f1c2-0000-7000-8000-0000000000c2",
      sentAt: new Date("2026-12-13T09:00:00Z"),
      kind: "text",
      text: "Trebuie un contactor nou",
      transcript: null,
      media: [],
      suggestions: [
        {
          id: "0193f1c2-0000-7000-8000-0000000000d2",
          version: 3,
          targetKind: "elevator",
          kind: "part",
          origin: "structurer",
          proposal: { part_name: "Contactor", quantity: 1, unit: "buc" },
          blocksLaunch: null,
        },
      ],
    });
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report(), later]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn(), resolve }}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByTestId("query-report")).toHaveLength(1);
    const chips = screen.getAllByTestId("query-suggestion").map((c) => c.textContent);
    expect(chips[0]).toContain("Lift stopped");
    expect(chips[1]).toContain("Part needed");
    // Both messages show, oldest first.
    expect(screen.getByText("Trebuie un contactor nou")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Resolved" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Resolved" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Lift stopped, Part needed");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Resolved" }).find((b) => dialog.contains(b))!,
    );
    await waitFor(() =>
      expect(resolve).toHaveBeenCalledWith({
        items: [
          { id: "0193f1c2-0000-7000-8000-0000000000d1", version: 1 },
          { id: "0193f1c2-0000-7000-8000-0000000000d2", version: 3 },
        ],
      }),
    );
  });

  it("puts newer days first, splits a lift's reports by day, and filters by day (Max, 2026-12-14)", async () => {
    const older = report({
      messageId: "0193f1c2-0000-7000-8000-0000000000c3",
      sentAt: new Date("2026-12-12T08:00:00Z"),
      transcript: "Raport vechi",
      media: [],
      suggestions: [
        {
          id: "0193f1c2-0000-7000-8000-0000000000d3",
          version: 1,
          targetKind: "elevator",
          kind: "visit",
          origin: "structurer",
          proposal: { summary: "Old visit" },
          blocksLaunch: null,
        },
      ],
    });
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report(), older]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    // Same lift, two days: two cards under two day headings, the newer day first.
    expect(screen.getAllByTestId("query-report")).toHaveLength(2);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toContain("13.12.2026");
    expect(headings[1]).toContain("12.12.2026");

    await userEvent.click(screen.getByRole("combobox", { name: "Day" }));
    await userEvent.click(await screen.findByRole("option", { name: "12.12.2026" }));
    expect(screen.getAllByTestId("query-report")).toHaveLength(1);
    expect(screen.getByText("Raport vechi")).toBeInTheDocument();
  });

  it("shows a lift stopped from Telegram on its card, and on its own when it has no card", () => {
    const OTHER = "0193f1c2-0000-7000-8000-0000000000e2";
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report()]}
          full={false}
          labels={{
            ...labels,
            elevators: {
              ...labels.elevators,
              [OTHER]: { internalCode: "L-000019", address: "Dacia 1", clientName: null },
            },
          }}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
          stops={[
            {
              id: "0193f1c2-0000-7000-8000-0000000000a1",
              elevatorId: ELEVATOR,
              from: "2026-12-13",
              reason: "breakdown",
              reportedAt: "2026-12-13T08:05:00Z",
            },
            {
              id: "0193f1c2-0000-7000-8000-0000000000a2",
              elevatorId: OTHER,
              from: "2026-12-13",
              reason: "awaiting_parts",
              reportedAt: "2026-12-13T15:38:00Z",
            },
          ]}
        />
      </ToastProvider>,
    );
    const card = screen.getByTestId("query-report");
    expect(card).toHaveTextContent("Stopped, awaiting Head of Servicing");
    expect(card).toHaveTextContent("Breakdown");
    const lone = screen.getByTestId("query-stop");
    expect(lone).toHaveTextContent("L-000019");
    expect(lone).toHaveTextContent("Awaiting Parts");
    expect(screen.getAllByRole("link", { name: "Open Stops To Confirm" })[0]).toHaveAttribute(
      "href",
      "/servicing/idle-periods",
    );
  });

  it("charts problems by day and switches to week, month, quarter and year", async () => {
    const points = (n: number, start: string) =>
      Array.from({ length: n }, (_, i) => ({ start, reports: i, stops: 0 }));
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
          activity={{
            day: points(30, "2026-12-14"),
            week: points(12, "2026-12-14"),
            month: points(12, "2026-12-01"),
            quarter: points(8, "2026-10-01"),
            year: points(5, "2026-01-01"),
          }}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Problems over time")).toBeInTheDocument();
    for (const by of ["Week", "Month", "Quarter", "Year", "Day"]) {
      await userEvent.click(screen.getByRole("tab", { name: by }));
      expect(screen.getByRole("tab", { name: by })).toHaveAttribute("aria-selected", "true");
    }
  });

  it("lists search hits with their lift, sender and chat (CRM revision 2 PR G)", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
          q="Rusu"
          search={{
            full: false,
            hits: [
              {
                messageId: "0193f1c2-0000-7000-8000-0000000000a1",
                sentAt: "2026-12-13T08:00:00Z",
                text: "Usa nu se inchide",
                transcript: null,
                senderName: "Ion Rusu",
                target: { kind: "elevator", elevatorId: ELEVATOR },
                chatTitle: "Deservirea",
                privateChat: false,
              },
            ],
          }}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: /1 report for “Rusu”/ })).toBeInTheDocument();
    const hit = screen.getByTestId("query-hit");
    expect(hit).toHaveTextContent("Usa nu se inchide");
    expect(hit).toHaveTextContent(/Ion Rusu · Deservirea/);
    expect(screen.getByRole("link", { name: "LFT-0012" })).toHaveAttribute(
      "href",
      `/register/elevators/${ELEVATOR}`,
    );
    expect(screen.getByRole("button", { name: "Clear search" })).toBeInTheDocument();
  });

  it("says when a search finds nothing", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[report()]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
          q="nimic"
          search={{ full: false, hits: [] }}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Nothing found")).toBeInTheDocument();
    expect(screen.queryByText(/Liftul de pe Ismail 12/)).not.toBeInTheDocument();
  });

  it("groups photos by day and lift, with a link to that day's report", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
          view="media"
          media={{
            full: false,
            media: ["f1", "f2"].map((f, i) => ({
              id: `0193f1c2-0000-7000-8000-00000000${f}0${i}`,
              kind: "photo" as const,
              fileId: `0193f1c2-0000-7000-8000-0000000000${f}`,
              messageId: "0193f1c2-0000-7000-8000-0000000000a1",
              sentAt: "2026-12-13T08:00:00Z",
              senderName: "Ion Rusu",
              target: { kind: "elevator" as const, elevatorId: ELEVATOR },
            })),
          }}
        />
      </ToastProvider>,
    );
    const groups = screen.getAllByTestId("media-group");
    expect(groups).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Open report" })).toHaveAttribute(
      "href",
      "/?day=2026-12-13&q=LFT-0012",
    );
    expect(screen.getByRole("tab", { name: "Photos and videos" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("plays one voice note at a time", () => {
    renderWithIntl(
      <ToastProvider>
        <QueriesScreen
          section="maintenance"
          reports={[
            report(),
            report({
              messageId: "0193f1c2-0000-7000-8000-0000000000c2",
              media: [
                {
                  id: "m3",
                  kind: "voice",
                  fileId: "0193f1c2-0000-7000-8000-0000000000f3",
                  status: "stored",
                  sentAt: new Date("2026-12-13T08:05:00Z"),
                  senderName: "Vasile Popa",
                },
              ],
            }),
          ]}
          full={false}
          labels={labels}
          idleReasons={reasons}
          actions={{ confirm: vi.fn(), reject: vi.fn() }}
        />
      </ToastProvider>,
    );
    const first = screen.getByLabelText("Voice note from Ion Rusu") as HTMLAudioElement;
    const second = screen.getByLabelText("Voice note from Vasile Popa") as HTMLAudioElement;
    const pause = vi.spyOn(first, "pause").mockImplementation(() => {});
    Object.defineProperty(first, "paused", { value: false });
    second.dispatchEvent(new Event("play"));
    expect(pause).toHaveBeenCalled();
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

describe("fieldsFor", () => {
  const l = {
    day: "Day",
    dayHint: "",
    idleReason: "Reason",
    text: "Text",
    partName: "Part",
    quantity: "Quantity",
    unit: "Unit",
  };
  const suggestion = (targetKind: "none" | "elevator", kind: "part" | "other") => ({
    ...report().suggestions[0]!,
    targetKind,
    kind,
  });

  it("lets the office correct a spare part with no elevator before it becomes a purchase request", () => {
    expect(fieldsFor(suggestion("none", "part"), reasons, l).map((f) => f.name)).toEqual([
      "partName",
      "quantity",
      "unit",
      "text",
    ]);
  });

  it("confirms any other report with no elevator as it is", () => {
    expect(fieldsFor(suggestion("none", "other"), reasons, l)).toEqual([]);
  });
});
