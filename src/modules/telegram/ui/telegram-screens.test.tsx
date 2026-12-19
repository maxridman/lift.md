import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { TelegramGroup } from "../service/chats";
import type { TelegramUser } from "../service/links";
import { TelegramGroupsScreen } from "./groups-screen";
import { TelegramLinkCard } from "./link-card";
import { TelegramUsersScreen } from "./users-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/telegram",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const group = (over: Partial<TelegramGroup> = {}): TelegramGroup => ({
  id: "0193f1c2-0000-7000-8000-0000000000a1",
  title: "Maintenance team",
  kind: "supergroup",
  status: "pending",
  context: null,
  botMember: "member",
  createdAt: "2026-12-13T08:00:00Z",
  decidedAt: null,
  ...over,
});

const user = (over: Partial<TelegramUser> = {}): TelegramUser => ({
  userId: "0193f1c2-0000-7000-8000-0000000000b1",
  name: "Ion Rusu",
  roleCode: "technician",
  tgName: "Ion",
  tgUsername: "ion_tech",
  linkedAt: "2026-12-13T08:00:00Z",
  lastSeenAt: null,
  groups: ["Maintenance team"],
  teams: ["maintenance"],
  ...over,
});

describe("Telegram screens", () => {
  beforeEach(cleanup);

  it("lists groups with their status and blocks one after confirming", async () => {
    const block = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    renderWithIntl(
      <ToastProvider>
        <TelegramGroupsScreen
          groups={[
            group(),
            group({
              id: "0193f1c2-0000-7000-8000-0000000000a2",
              title: "Montaj",
              status: "approved",
              context: "installation",
            }),
          ]}
          approve={vi.fn()}
          block={block}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Maintenance team").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Installation").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Change context" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Block" })[0]!);
    // The dialog's confirm button is the last "Block".
    const buttons = await screen.findAllByRole("button", { name: "Block" });
    fireEvent.click(buttons.at(-1)!);
    await waitFor(() => expect(block).toHaveBeenCalledWith({ chatId: group().id }));
  });

  it("splits users by team and shows unlink only to admins", () => {
    const users = [
      user(),
      user({
        userId: "0193f1c2-0000-7000-8000-0000000000b2",
        name: "Ana Pop",
        roleCode: "installation",
        teams: ["installation"],
      }),
      user({
        userId: "0193f1c2-0000-7000-8000-0000000000b3",
        name: "Vera Lungu",
        roleCode: "accounting",
        teams: [],
      }),
    ];
    renderWithIntl(
      <ToastProvider>
        <TelegramUsersScreen users={users} roleLabels={{ technician: "Technician" }} />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Ion Rusu").length).toBeGreaterThan(0);
    expect(screen.queryByText("Ana Pop")).toBeNull();
    expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull();
  });

  it("makes a link code and shows the line to send", async () => {
    const createCode = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        code: "abcDEF123456",
        expiresAt: "2026-12-13T08:10:00Z",
        deepLink: "https://t.me/lift_md_bot?start=abcDEF123456",
      },
    });
    renderWithIntl(
      <ToastProvider>
        <TelegramLinkCard link={null} createCode={createCode} unlink={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Link Telegram" }));
    expect(await screen.findByText("/start abcDEF123456")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the bot" }).getAttribute("href")).toBe(
      "https://t.me/lift_md_bot?start=abcDEF123456",
    );
    // Copy buttons, to send the line or the link to the person (Max 2026-12-19).
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/start abcDEF123456"));
    expect(await screen.findByText("Command copied")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith("https://t.me/lift_md_bot?start=abcDEF123456"),
    );
  });

  it("shows the linked account", () => {
    renderWithIntl(
      <ToastProvider>
        <TelegramLinkCard
          link={{ tgName: "Ion", tgUsername: "ion_tech", linkedAt: "2026-12-13T08:00:00Z" }}
          createCode={vi.fn()}
          unlink={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Ion")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unlink" })).toBeTruthy();
  });
});
