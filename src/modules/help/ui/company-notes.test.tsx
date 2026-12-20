import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl as renderBare } from "../../../../tests/utils/render";
import { CompanyNotes, type CompanyNotesActions, type CompanyNotesData } from "./company-notes";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/help/stops",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const renderWithIntl = (ui: React.ReactElement) => renderBare(<ToastProvider>{ui}</ToastProvider>);

function actions(data: CompanyNotesData): CompanyNotesActions {
  return {
    load: vi.fn(async () => ({ ok: true as const, data })),
    create: vi.fn(async () => ({ ok: true as const, data: { id: "n" } })),
    save: vi.fn(async () => ({ ok: true as const, data: { id: "n" } })),
    archive: vi.fn(async () => ({ ok: true as const, data: null })),
  };
}

const note = {
  id: "0190a2b4-0000-7000-8000-000000000001",
  version: 1,
  text: "Call the office first.\nForm: https://lift.md/form.",
  body: { en: "Call the office first.\nForm: https://lift.md/form." },
  image: null,
};

describe("CompanyNotes", () => {
  afterEach(cleanup);

  it("shows nothing to a reader when the article has no notes", async () => {
    const a = actions({ notes: [], canManage: false });
    const { container } = renderWithIntl(<CompanyNotes articleId="stops" actions={a} />);
    await vi.waitFor(() => expect(a.load).toHaveBeenCalledWith({ articleId: "stops" }));
    await vi.waitFor(() => expect(container.querySelector("[aria-busy]")).toBeNull());
    expect(screen.queryByTestId("help-notes")).toBeNull();
  });

  it("shows a note's text with its web address as a link, without edit buttons", async () => {
    renderWithIntl(
      <CompanyNotes articleId="stops" actions={actions({ notes: [note], canManage: false })} />,
    );
    expect(await screen.findByRole("heading", { name: "Company Rules" })).toBeVisible();
    const link = screen.getByRole("link", { name: "https://lift.md/form" });
    expect(link).toHaveAttribute("href", "https://lift.md/form");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Company Note" })).toBeNull();
  });

  it("lets a manager add, edit and archive notes", async () => {
    const a = actions({ notes: [note], canManage: true });
    renderWithIntl(<CompanyNotes articleId="stops" actions={a} />);
    expect(await screen.findByRole("button", { name: "Add Company Note" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(await screen.findByText("Archive this note?")).toBeVisible();
  });
});
