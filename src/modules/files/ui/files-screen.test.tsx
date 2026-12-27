import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, type UploadTransport } from "@/ui";

import { dropFiles } from "../../../../tests/utils/drop-files";
import { renderWithIntl } from "../../../../tests/utils/render";
import type { Level } from "../engine/access";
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

const MANAGER: { userId: string; level: Level }[] = [{ userId: ANA, level: "manage" }];

/** Uploads that pass at once, numbering the file ids. */
function okTransport(): UploadTransport {
  let n = 0;
  return {
    sha256: async () => "a".repeat(64),
    begin: async () => {
      n += 1;
      return {
        fileId: `00000000-0000-7000-8000-00000000000${n}`,
        uploadUrl: "https://s3.test/u",
        headers: {},
      };
    },
    put: async (_url, _file, _headers, onProgress) => onProgress(1),
    complete: async () => ({ status: "verified" as const }),
    status: async () => ({ status: "verified" as const }),
    wait: async () => undefined,
  };
}

const pdf = (name: string) => new File(["%PDF"], name, { type: "application/pdf" });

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
        uploadTransport={okTransport()}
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

  it("offers the delete right in the Share dialog", async () => {
    const a = actions();
    render(view(), a, [...MANAGER, { userId: ION, level: "write" }]);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("combobox", { name: /Ion Popa/ }));
    const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(names).toEqual(["Can view", "Can edit", "Can delete", "Can manage"]);
    await userEvent.click(screen.getByRole("option", { name: "Can delete" }));
    expect(a.setRight).toHaveBeenCalledWith({ folderId: TOP, userId: ION, level: "delete" });
  });

  it.each([
    ["write", false],
    ["delete", true],
  ] as const)("offers deleting to %s: %s", async (level, offered) => {
    render(view({ level }), actions(), []);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Botanica" }));
    expect(await screen.findByRole("menuitem", { name: "Rename" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Delete" }) !== null).toBe(offered);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Actions for plan.pdf" }));
    expect(await screen.findByRole("menuitem", { name: "Download" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Delete" }) !== null).toBe(offered);
  });

  it("offers deleting a shared top folder to its manager only", async () => {
    const createdAt = "2026-12-13T10:00:00Z";
    render(
      view({
        folder: null,
        path: [],
        level: "write",
        folders: [
          { id: TOP, name: "Projects 2026", createdAt, level: "manage" },
          { id: "t2", name: "Service 2026", createdAt, level: "delete" },
        ],
        entries: [],
      }),
    );
    expect(screen.queryByRole("button", { name: "Actions for Service 2026" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Projects 2026" }));
    expect(await screen.findByRole("menuitem", { name: "Delete" })).toBeTruthy();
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

  it("uploads files dropped on the page into the open folder, by themselves", async () => {
    const a = actions();
    render(view({ folder: { id: "f9", name: "Acte", isTop: false }, level: "write" }), a);
    dropFiles(screen.getByTestId("files-drop-zone"), [pdf("act-1.pdf"), pdf("act-2.pdf")]);
    const dialog = await screen.findByRole("dialog", { name: "Upload" });
    expect(await within(dialog).findByText("act-1.pdf")).toBeTruthy();
    await waitFor(() =>
      expect(a.addFiles).toHaveBeenCalledWith({
        space: "shared",
        folderId: "f9",
        fileIds: ["00000000-0000-7000-8000-000000000001", "00000000-0000-7000-8000-000000000002"],
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("uploads files dropped on a folder row into that folder", async () => {
    const a = actions();
    render(view(), a);
    const row = screen.getByRole("link", { name: "Botanica" }).closest("li")!;
    dropFiles(row, [pdf("plan.pdf")]);
    expect(await screen.findByRole("dialog", { name: "Upload to Botanica" })).toBeTruthy();
    await waitFor(() =>
      expect(a.addFiles).toHaveBeenCalledWith(expect.objectContaining({ folderId: "f2" })),
    );
  });

  it("says a dropped folder can't be uploaded, and uploads the files beside it", async () => {
    render(view());
    dropFiles(screen.getByTestId("files-drop-zone"), [pdf("one.pdf")], { folders: ["Old"] });
    expect(await screen.findByText("A folder can’t be dropped")).toBeTruthy();
    expect(await screen.findByRole("dialog", { name: "Upload" })).toBeTruthy();
  });

  it("takes no drop from a reader, nor at the top of Shared Files outside a writable folder", () => {
    const a = actions();
    render(view({ level: "read" }), a, []);
    dropFiles(screen.getByTestId("files-drop-zone"), [pdf("x.pdf")]);
    dropFiles(screen.getByRole("link", { name: "Botanica" }).closest("li")!, [pdf("y.pdf")]);
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    render(
      view({
        folder: null,
        path: [],
        level: "write",
        folders: [
          { id: TOP, name: "Projects 2026", createdAt: "2026-12-13T10:00:00Z", level: "read" },
          { id: "t2", name: "Service 2026", createdAt: "2026-12-13T10:00:00Z", level: "write" },
        ],
        entries: [],
      }),
    );
    dropFiles(screen.getByTestId("files-drop-zone"), [pdf("x.pdf")]);
    dropFiles(screen.getByRole("link", { name: "Projects 2026" }).closest("li")!, [pdf("y.pdf")]);
    expect(screen.queryByRole("dialog")).toBeNull();
    dropFiles(screen.getByRole("link", { name: "Service 2026" }).closest("li")!, [pdf("z.pdf")]);
    expect(screen.getByRole("dialog", { name: "Upload to Service 2026" })).toBeTruthy();
  });
});
