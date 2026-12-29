import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { CalendarLinkCard, type CalendarLinkView } from "./calendar-link-card";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/profile",
  useSearchParams: () => new URLSearchParams(),
}));

const TOKEN = "s".repeat(43);

function setup(link: CalendarLinkView) {
  const create = vi.fn(async () => ({ ok: true as const, data: { token: TOKEN } }));
  const stop = vi.fn(async () => ({ ok: true as const, data: undefined }));
  renderWithIntl(
    <ToastProvider>
      <CalendarLinkCard link={link} appUrl="https://crm.lift.md/" create={create} stop={stop} />
    </ToastProvider>,
  );
  return { create, stop };
}

describe("CalendarLinkCard", () => {
  it("makes a link and shows its address once, with a warning", async () => {
    const user = userEvent.setup();
    const { create } = setup({ active: false, createdAt: null, lastReadAt: null });
    expect(screen.getByText("You have no calendar link.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create link" }));
    expect(create).toHaveBeenCalledOnce();
    expect(await screen.findByLabelText("Calendar address")).toHaveTextContent(
      `https://crm.lift.md/api/v1/calendar/${TOKEN}.ics`,
    );
    expect(screen.getByText("Copy the address now")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy address" })).toBeInTheDocument();
  });

  it("asks before stopping a live link, and never shows its address again", async () => {
    const user = userEvent.setup();
    const { stop } = setup({
      active: true,
      createdAt: "2026-12-29T10:00:00.000Z",
      lastReadAt: null,
    });
    expect(screen.getByText(/Your calendar link is on/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Calendar address")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Stop link" }));
    expect(stop).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Stop the calendar link?" });
    await user.click(within(dialog).getByRole("button", { name: "Stop link" }));
    expect(stop).toHaveBeenCalledOnce();
  });

  it("replaces a live link only after confirming, then shows the new address", async () => {
    const user = userEvent.setup();
    const { create } = setup({
      active: true,
      createdAt: "2026-12-29T10:00:00.000Z",
      lastReadAt: "2026-12-29T11:00:00.000Z",
    });
    await user.click(screen.getByRole("button", { name: "Replace link" }));
    const dialog = await screen.findByRole("dialog", { name: "Replace the calendar link?" });
    await user.click(within(dialog).getByRole("button", { name: "Replace link" }));
    expect(create).toHaveBeenCalledOnce();
    expect(await screen.findByLabelText("Calendar address")).toBeInTheDocument();
  });
});
