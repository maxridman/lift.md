import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { AllNotificationsScreen } from "./all-screen";

const mark = vi.fn().mockResolvedValue({ ok: true, data: { marked: 1 } });
vi.mock("../actions", () => ({
  markNotificationsReadAction: (raw: unknown) => mark(raw),
  listMyNotificationsAction: vi.fn(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const item = (id: string, read: boolean) => ({
  id,
  template: "billing.statements.stale" as const,
  data: { month: "2026-03", count: 2 },
  createdAt: "2026-12-19T10:00:00Z",
  read,
});

describe("AllNotificationsScreen (Max 2026-12-19)", () => {
  beforeEach(() => {
    cleanup();
    mark.mockClear();
  });

  it("lists read and unread notices and marks one read when it is opened", async () => {
    renderWithIntl(
      <AllNotificationsScreen
        items={[
          item("00000000-0000-4000-8000-000000000001", false),
          item("00000000-0000-4000-8000-000000000002", true),
        ]}
        unread={1}
        nextCursor={null}
        isFirstPage
      />,
    );
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent("Unread:");
    expect(links[1]).not.toHaveTextContent("Unread:");
    await userEvent.click(links[0]!);
    expect(mark).toHaveBeenCalledWith({ ids: ["00000000-0000-4000-8000-000000000001"] });
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeEnabled();
  });

  it("says when there is nothing yet", () => {
    renderWithIntl(<AllNotificationsScreen items={[]} unread={0} nextCursor={null} isFirstPage />);
    expect(screen.getByText("You have no notifications yet")).toBeInTheDocument();
  });
});
