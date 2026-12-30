import { cleanup, screen, within } from "@testing-library/react";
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

  const openCard = async () => {
    const { container } = show("none");
    await userEvent.click(screen.getByText("Permissions"));
    await screen.findByRole("table");
    return {
      rows: () => [...container.querySelectorAll<HTMLElement>("tr[data-permission]")],
      section: (id: string) =>
        container.querySelector<HTMLElement>(`[data-permission-section="${id}"]`)!,
    };
  };

  it("folds the permissions, then each of the eight sections, with counts", async () => {
    show("none");
    expect(screen.getByText(/^2 of \d+ · Accounting role · 1 individual$/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    cleanup();

    const { rows, section } = await openCard();
    expect(rows()).toHaveLength(0);
    expect(screen.getAllByRole("button", { expanded: false })).toHaveLength(8);
    const toggle = within(section("administration")).getByRole("button", { expanded: false });
    expect(toggle).toHaveTextContent("1 individual");
    await userEvent.click(toggle);
    expect(rows().length).toBeGreaterThan(0);
    await userEvent.click(toggle);
    expect(rows()).toHaveLength(0);
  });

  it("lists what differs from the role first, with a way back to it", async () => {
    await openCard();
    const differences = screen.getByRole("region", { name: "Differs from the role" });
    expect(within(differences).getByText("View background jobs")).toBeInTheDocument();
    expect(within(differences).getByText("Granted individually")).toBeInTheDocument();
    expect(within(differences).getByText("Month end · by Max")).toBeInTheDocument();
    await userEvent.click(within(differences).getByRole("button", { name: /^Back to role/ }));
    expect(await screen.findByRole("dialog", { name: /View background jobs/ })).toBeInTheDocument();
  });

  it("finds permissions by name and by filter", async () => {
    const { rows, section } = await openCard();
    const search = screen.getByRole("searchbox", { name: "Find a permission" });
    await userEvent.type(search, "BACKGROUND job");
    expect(rows().map((r) => r.dataset.permission)).toEqual(["admin.jobs.read"]);
    await userEvent.clear(search);

    await userEvent.click(screen.getByRole("button", { name: "Has" }));
    expect(rows().map((r) => r.dataset.permission)).toEqual(["billing.read", "admin.jobs.read"]);
    // The head still counts the whole section, not only the matches.
    expect(section("administration")).toHaveTextContent(/1 of 1[0-9]/);
    await userEvent.type(search, "zzz");
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("Nothing found")).toBeInTheDocument();
  });

  it("asks before a switch grants or revokes", async () => {
    const { section } = await openCard();
    await userEvent.click(within(section("finance")).getByRole("button", { expanded: false }));
    const revoke = screen.getByRole("switch", { name: "View billing and fees" });
    expect(revoke).toBeChecked();
    await userEvent.click(revoke);
    expect(await screen.findByRole("dialog", { name: /^Revoke/ })).toBeInTheDocument();
    expect(revoke).toBeChecked();
  });
});
