import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { FieldServicingButtons } from "./field-servicing";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ELEVATOR = "0193f1c2-0000-7000-8000-000000000001";
const noop = vi.fn();
const actions = { addVisit: noop, reportStopped: noop, backInService: noop, requestPart: noop };

function renderButtons(
  can: { log: boolean; idle: boolean; parts: boolean },
  openIdle: Parameters<typeof FieldServicingButtons>[0]["openIdle"] = null,
) {
  renderWithIntl(
    <ToastProvider>
      <FieldServicingButtons
        elevatorId={ELEVATOR}
        openIdle={openIdle}
        can={can}
        actions={actions}
      />
    </ToastProvider>,
  );
}

describe("FieldServicingButtons", () => {
  it("shows only the buttons the permissions allow", () => {
    renderButtons({ log: true, idle: false, parts: false });
    expect(screen.getByRole("button", { name: "Log visit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report stopped" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Request part" })).toBeNull();
  });

  it("offers back in service while a stop is open", () => {
    renderButtons(
      { log: true, idle: true, parts: true },
      {
        id: ELEVATOR,
        from: "2026-12-01",
        reason: "breakdown",
        status: "reported",
        affectsFee: true,
      },
    );
    expect(screen.getByRole("button", { name: "Back in service" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report stopped" })).toBeNull();
  });

  it("records a video from the lift page and opens the visit form with it attached", async () => {
    renderButtons({ log: true, idle: false, parts: false });
    expect(screen.getByRole("button", { name: "Video" })).toBeInTheDocument();
    const input = screen.getByTestId("field-video-input");
    expect(input).toHaveAttribute("accept", "video/mp4,video/quicktime");
    expect(input).toHaveAttribute("capture", "environment");
    await userEvent.upload(
      input,
      new File([new Uint8Array(64)], "IMG_2455.MOV", { type: "video/quicktime" }),
    );
    const form = await screen.findByRole("dialog", { name: "Log a visit" });
    expect(within(form).getByText("IMG_2455.MOV")).toBeInTheDocument();
    // The shot is attached; there is no picker of its own (Max 2026-12-14).
    expect(within(form).queryByRole("button", { name: "Add files" })).toBeNull();
  });

  it("puts Photo beside Video, opening the camera, and has no voice note", () => {
    renderButtons({ log: true, idle: false, parts: false });
    const group = screen.getByRole("group", { name: "Take a photo or video" });
    expect(within(group).getByRole("button", { name: "Photo" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "Video" })).toBeInTheDocument();
    const input = screen.getByTestId("field-photo-input");
    expect(input).toHaveAttribute("accept", "image/*");
    expect(input).toHaveAttribute("capture", "environment");
    expect(screen.queryByRole("button", { name: /voice/i })).toBeNull();
  });

  it("logs a visit with only a comment", async () => {
    renderButtons({ log: true, idle: false, parts: false });
    await userEvent.click(screen.getByRole("button", { name: "Log visit" }));
    const form = await screen.findByRole("dialog", { name: "Log a visit" });
    expect(within(form).getByRole("textbox", { name: /^Comment/ })).toBeInTheDocument();
    expect(within(form).queryByRole("combobox")).toBeNull();
    expect(within(form).queryByRole("button", { name: "Add files" })).toBeNull();
  });

  it("requests a part without asking for a price", async () => {
    renderButtons({ log: false, idle: false, parts: true });
    await userEvent.click(screen.getByRole("button", { name: "Request part" }));
    const form = await screen.findByRole("dialog");
    expect(within(form).getByRole("textbox", { name: "Part" })).toBeInTheDocument();
    expect(within(form).queryByText(/price/i)).toBeNull();
  });

  it("says the account is read-only without any write permission", () => {
    renderButtons({ log: false, idle: false, parts: false });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText(/can't record work/)).toBeInTheDocument();
  });
});
