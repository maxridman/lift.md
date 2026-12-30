import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { UserDetailScreen, type UserDetailView } from "./user-detail-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("../actions", () => ({}));

const user: UserDetailView = {
  id: "u1",
  name: "Ana Popescu",
  email: "ana@lift.local",
  phoneNumber: null,
  image: null,
  role: "accounting",
  locale: "en",
  status: "active",
  createdAt: "2026-12-01T10:00:00.000Z",
  telegram: "none",
  roleDefaults: ["billing.read"],
  effective: ["billing.read", "admin.jobs.read"],
  overrides: [
    {
      permission: "admin.jobs.read",
      effect: "grant",
      reason: "Month end",
      lastDay: null,
      active: true,
      createdByName: "Max",
    },
  ],
};

const show = (telegram: UserDetailView["telegram"]) =>
  renderWithIntl(
    <ToastProvider>
      <UserDetailScreen
        user={{ ...user, telegram }}
        isSelf={false}
        canSetPhoto={false}
        roles={[{ value: "accounting", label: "Accounting" }]}
        sessions={[]}
        canEndSessions={false}
      />
    </ToastProvider>,
  );

describe("UserDetailScreen", () => {
  it("says which Telegram account is linked", () => {
    show({ tgName: "Ana P", tgUsername: "anap", linkedAt: "2026-12-20T10:00:00.000Z" });
    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(screen.getByText("@anap")).toBeInTheDocument();
  });

  it("says when Telegram is not linked, and nothing to a reader who may not know", () => {
    const { unmount } = show("none");
    expect(screen.getByText("Not linked")).toBeInTheDocument();
    unmount();
    show(null);
    expect(screen.queryByText("Telegram")).toBeNull();
  });

  it("folds the permissions, then each section, with counts", async () => {
    const { container } = show("none");
    const rows = () => container.querySelectorAll("tr[data-permission]");
    expect(screen.getByText(/^2 of \d+ · 1 individual$/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();

    await userEvent.click(screen.getByText("Permissions"));
    const table = await screen.findByRole("table");
    expect(rows()).toHaveLength(0);

    const group = container.querySelector<HTMLElement>('[data-permission-group="admin"]')!;
    const toggle = within(group).getByRole("button", { expanded: false });
    expect(toggle).toHaveTextContent("1 individual");
    await userEvent.click(toggle);
    // Once in its column and once under the name, for phones.
    expect(within(table).getAllByText("Month end · by Max")).toHaveLength(2);
    const shown = rows().length;
    expect(shown).toBeGreaterThan(0);
    await userEvent.click(toggle);
    expect(rows()).toHaveLength(0);
  });
});
