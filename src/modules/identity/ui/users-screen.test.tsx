import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type UserRowView, UsersScreen } from "./users-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/admin/users",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("../actions", () => ({}));

const person = (name: string, telegramLinked: boolean | null): UserRowView => ({
  id: name,
  name,
  email: `${name}@lift.local`,
  phoneNumber: null,
  image: null,
  role: "technician",
  status: "active",
  telegramLinked,
});

const show = (users: UserRowView[]) =>
  renderWithIntl(
    <ToastProvider>
      <UsersScreen users={users} roles={[{ value: "technician", label: "Technician" }]} />
    </ToastProvider>,
  );

describe("UsersScreen", () => {
  it("says who has linked Telegram, in the table and in the phone cards", () => {
    show([person("ana", true), person("ion", false)]);
    for (const list of [screen.getByRole("table"), screen.getByRole("list", { name: "Users" })]) {
      expect(within(list).getByText("Linked")).toBeInTheDocument();
      expect(within(list).getByText("Not linked")).toBeInTheDocument();
    }
  });

  it("has no Telegram column for a reader who may not see the links", () => {
    show([person("ana", null)]);
    expect(screen.queryByText("Telegram")).toBeNull();
  });
});
