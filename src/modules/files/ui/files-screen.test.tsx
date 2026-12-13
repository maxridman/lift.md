import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { type FilesActions, FilesScreen } from "./files-screen";
import type { FilesScreenView } from "./types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/files/shared",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const TOP = "0194f1c2-0000-7000-8000-0000000000f1";
const ANA = "0194f1c2-0000-7000-8000-0000000000a1";
const ION = "0194f1c2-0000-7000-8000-0000000000a2";

const actions = (): FilesActions => ({
  createFolder: vi.fn().mockResolvedValue({ ok: true, data: { id: "x" } }),
  renameFolder: vi.fn().mockResolvedValue({ ok: true, data: null }),
  deleteFolder: vi.fn().mockResolvedValue({ ok: true, data: null }),
  addFiles: vi.fn().mockResolvedValue({ ok: true, data: { ids: [] } }),
  deleteEntry: vi.fn().mockResolvedValue({ ok: true, data: null }),
  setRight: vi.fn().mockResolvedValue({ ok: true, data: null }),
  removeRight: vi.fn().mockResolvedValue({ ok: true, data: null }),
});

const view = (over: Partial<FilesScreenView> = {}): FilesScreenView => ({
  space: "shared",
  folder: { id: TOP, name: "Projects 2026", isTop: true },
  path: [{ id: TOP, name: "Projects 2026" }],
  level: "manage",
  folders: [{ id: "f2", name: "Botanica", createdAt: "2026-12-13T10:00:00Z", level: null }],
  entries: [
    {
      id: "e1",
      createdAt: "2026-12-13T10:00:00Z",
      file: { name: "plan.pdf", mimeType: "application/pdf", sizeBytes: 2048 },
    },
    { id: "e2", createdAt: "2026-12-13T10:00:00Z", file: null },
  ],
  ...over,
});

const MANAGER = [{ userId: ANA, level: "manage" as const }];

const render = (v: FilesScreenView, a = actions(), rights = MANAGER) =>
  renderWithIntl(
    <ToastProvider>
      <FilesScreen
        view={v}
        rights={rights}
        staff={[
          { id: ANA, name: "Ana Rusu" },
          { id: ION, name: "Ion Popa" },
        ]}
        actions={a}
      />
    </ToastProvider>,
  );

describe("FilesScreen", () => {
  beforeEach(cleanup);

  it("lists folders before files, downloads through Files, and shows a file being checked", () => {
    render(view());
    const rows = within(screen.getByRole("list", { name: "Folders and files" })).getAllByRole(
      "listitem",
    );
    expect(rows[0]!.textContent).toContain("Botanica");
    expect(rows[1]!.textContent).toContain("plan.pdf");
    expect(screen.getByRole("link", { name: "plan.pdf" }).getAttribute("href")).toBe(
      "/api/v1/files/entries/e1",
    );
    expect(screen.getByText("Checking the file…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Upload" })).toBeTruthy();
  });

  it("offers only viewing to a reader", () => {
    render(view({ level: "read" }), actions(), []);
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New Folder" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Actions for Botanica" })).toBeNull();
  });

  it("does not upload at the top of Shared Files, only creates folders", () => {
    render(
      view({
        folder: null,
        path: [],
        level: "write",
        folders: [
          { id: TOP, name: "Projects 2026", createdAt: "2026-12-13T10:00:00Z", level: "read" },
        ],
        entries: [],
      }),
    );
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.getByRole("button", { name: "New Folder" })).toBeTruthy();
    expect(screen.getByText("Can view")).toBeTruthy();
    // A top folder the user only reads has no rename or delete.
    expect(screen.queryByRole("button", { name: "Actions for Projects 2026" })).toBeNull();
  });

  it("gives a person access from the Share dialog", async () => {
    const a = actions();
    render(view(), a);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Ana Rusu")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Add person" }));
    await userEvent.click(await screen.findByRole("option", { name: "Ion Popa" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add person" }));
    expect(a.setRight).toHaveBeenCalledWith({ folderId: TOP, userId: ION, level: "read" });
  });

  it("asks before deleting a folder and its contents", async () => {
    const a = actions();
    render(view(), a);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Botanica" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Everything inside it is deleted too.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(a.deleteFolder).toHaveBeenCalledWith({ space: "shared", folderId: "f2" });
  });
});
