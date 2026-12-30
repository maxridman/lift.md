import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { NoticeSettings } from "../service/settings";
import { NoticeSettingsCard } from "./settings-card";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/profile",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const SETTINGS: NoticeSettings = {
  categories: [
    { category: "tasks", bell: true, telegram: true, push: true },
    { category: "procurement", bell: true, telegram: true, push: true },
  ],
  quietEnabled: true,
  quietFrom: 1200,
  quietTo: 480,
  burstLimit: 5,
  quietMode: "silent",
};

function renderCard(save = vi.fn().mockResolvedValue({ ok: true, data: SETTINGS }), linked = true) {
  renderWithIntl(
    <ToastProvider>
      <NoticeSettingsCard settings={SETTINGS} telegramLinked={linked} save={save} />
    </ToastProvider>,
  );
  return save;
}

/** The card is folded at first (Max 2026-12-19); its title opens it. */
async function openCard() {
  await userEvent.click(screen.getByRole("heading", { name: "Notifications" }));
}

describe("NoticeSettingsCard (ADR-097)", () => {
  beforeEach(cleanup);

  it("starts folded under its title", () => {
    renderCard();
    expect(screen.getByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "CRM bell: Tasks" })).not.toBeInTheDocument();
  });

  it("lists only the person's kinds, with a bell and a Telegram switch each", async () => {
    renderCard();
    await openCard();
    expect(screen.getByRole("switch", { name: "CRM bell: Tasks" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Telegram: Procurement" })).toBeChecked();
    expect(screen.queryByText("Billing")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Quiet hours/ })).toBeChecked();
    // In quiet hours: without sound (default) or wait (Max 2026-12-19).
    expect(screen.getByRole("combobox", { name: "In quiet hours" })).toHaveTextContent(
      "Send without sound",
    );
  });

  it("saves only after a change, with what was switched", async () => {
    const save = renderCard();
    await openCard();
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole("switch", { name: "Telegram: Procurement" }));
    await userEvent.click(screen.getByRole("switch", { name: /Quiet hours/ }));
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0]).toEqual({
      ...SETTINGS,
      quietEnabled: false,
      categories: [
        { category: "tasks", bell: true, telegram: true, push: true },
        { category: "procurement", bell: true, telegram: false, push: true },
      ],
    });
    await waitFor(() => expect(button).toBeDisabled());
  });

  it("has a push switch for each kind when push is available (ADR-119)", async () => {
    const save = vi.fn().mockResolvedValue({ ok: true, data: SETTINGS });
    renderWithIntl(
      <ToastProvider>
        <NoticeSettingsCard
          settings={SETTINGS}
          telegramLinked
          devices={<p>My Devices here</p>}
          save={save}
        />
      </ToastProvider>,
    );
    await openCard();
    expect(screen.getByText("My Devices here")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Push: Tasks" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![0].categories[0]).toEqual({
      category: "tasks",
      bell: true,
      telegram: true,
      push: false,
    });
  });

  it("has no push column without push keys on the server", async () => {
    renderCard();
    await openCard();
    expect(screen.queryByRole("switch", { name: "Push: Tasks" })).not.toBeInTheDocument();
  });

  it("says Telegram messages start after linking", async () => {
    renderCard(undefined, false);
    await openCard();
    expect(screen.getByText(/once you link Telegram/)).toBeInTheDocument();
  });

  it("says when a person has no kinds at all", async () => {
    renderWithIntl(
      <ToastProvider>
        <NoticeSettingsCard
          settings={{ ...SETTINGS, categories: [] }}
          telegramLinked
          save={vi.fn()}
        />
      </ToastProvider>,
    );
    await openCard();
    expect(screen.getByText("Your role gets no notifications.")).toBeInTheDocument();
  });
});
