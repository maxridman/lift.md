import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, type UploadTransport } from "@/ui";

import { dropFiles } from "../../../../tests/utils/drop-files";
import { routerMock } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import type { Level } from "../engine/access";
import { type FilesActions, FilesScreen } from "./files-screen";
import type { FilesScreenView, FilesTreeData, LoadFolders } from "./types";

// jsdom has no canvas: the document stays loading, which is all these tests need.
vi.mock("pdfjs-dist", () => ({
  version: "test",
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: new Promise(() => {}), destroy: async () => {} }),
}));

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
  createLink: vi.fn(),
});

const view = (over: Partial<FilesScreenView> = {}): FilesScreenView => ({
  space: "shared",
  owner: null,
  search: null,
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

const TREE: FilesTreeData = {
  own: [{ id: "p1", name: "Leave", hasFolders: false }],
  shared: [
    { id: TOP, name: "Projects 2026", hasFolders: true },
    { id: "t2", name: "Service 2026", hasFolders: true },
  ],
  owners: null,
  bin: true,
  links: true,
  levels: { [`folder:${TOP}`]: [{ id: "f2", name: "Botanica", hasFolders: false }] },
};
const noFolders: LoadFolders = async () => ({ ok: true, data: [] });

const render = (
  v: FilesScreenView,
  a = actions(),
  rights = MANAGER,
  {
    tree = TREE,
    load = noFolders,
    mayLink = false,
  }: { tree?: FilesTreeData; load?: LoadFolders; mayLink?: boolean } = {},
) =>
  renderWithIntl(
    <ToastProvider>
      <FilesScreen
        view={v}
        tree={tree}
        loadFolders={load}
        rights={rights}
        mayLink={mayLink}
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
  beforeEach(() => {
    cleanup();
    routerMock.push.mockClear();
    window.localStorage.clear();
  });
  const list = () => screen.getByRole("list", { name: "Folders and files" });
  const nav = () => screen.getByRole("navigation", { name: "Folders" });

  it("lists folders before files, downloads through Files, and shows a file being checked", () => {
    const sheet = {
      id: "e3",
      createdAt: "2026-12-13T10:00:00Z",
      file: {
        name: "costs.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        sizeBytes: 10,
      },
    };
    render(view({ entries: [...view().entries, sheet] }));
    const rows = within(screen.getByRole("list", { name: "Folders and files" })).getAllByRole(
      "listitem",
    );
    expect(rows[0]!.textContent).toContain("Botanica");
    expect(rows[1]!.textContent).toContain("plan.pdf");
    expect(screen.getByRole("link", { name: "costs.xlsx" }).getAttribute("href")).toBe(
      "/api/v1/files/entries/e3",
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
    expect(
      await screen.findByText(/Everything inside it is deleted too\. .*from the Bin for 30 days/),
    ).toBeTruthy();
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

  it.each([
    ["the heading", () => screen.getByRole("heading", { level: 1 })],
    ["the search box", () => screen.getByRole("searchbox")],
    ["the folder tree", () => nav()],
  ])("takes files dropped on %s, not only on the list", async (_where, target) => {
    render(view({ folder: { id: "f9", name: "Acte", isTop: false }, level: "write" }));
    dropFiles(target(), [pdf("act-1.pdf")]);
    expect(await screen.findByRole("dialog", { name: "Upload" })).toBeTruthy();
  });

  it("keeps an open dialog when files are dropped on it", async () => {
    render(view());
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    const dialog = await screen.findByRole("dialog");
    const title = dialog.textContent;
    dropFiles(dialog, [pdf("act-1.pdf")]);
    expect(screen.getByRole("dialog").textContent).toBe(title);
    expect(screen.queryByRole("dialog", { name: "Upload" })).toBeNull();
  });

  it("uploads files dropped on a folder row into that folder", async () => {
    const a = actions();
    render(view(), a);
    const row = within(list()).getByRole("link", { name: "Botanica" }).closest("li")!;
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
    dropFiles(within(list()).getByRole("link", { name: "Botanica" }).closest("li")!, [
      pdf("y.pdf"),
    ]);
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
    dropFiles(within(list()).getByRole("link", { name: "Projects 2026" }).closest("li")!, [
      pdf("y.pdf"),
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
    dropFiles(within(list()).getByRole("link", { name: "Service 2026" }).closest("li")!, [
      pdf("z.pdf"),
    ]);
    expect(screen.getByRole("dialog", { name: "Upload to Service 2026" })).toBeTruthy();
  });

  it("opens the tree down to the open folder and marks it", () => {
    render(view());
    const current = within(nav()).getByRole("link", { current: "page" });
    expect(current.textContent).toBe("Projects 2026");
    expect(within(nav()).getByRole("link", { name: "Botanica" }).getAttribute("href")).toBe(
      "/files/shared?folder=f2",
    );
    // My Files is closed until its arrow is pressed, and a folder without folders has none.
    expect(within(nav()).queryByRole("link", { name: "Leave" })).toBeNull();
    expect(within(nav()).queryByRole("button", { name: "Folders in Botanica" })).toBeNull();
  });

  it("loads the folders of another branch when its arrow is pressed", async () => {
    const load = vi.fn<LoadFolders>().mockResolvedValue({
      ok: true,
      data: [{ id: "s1", name: "Riscani", hasFolders: false }],
    });
    render(view(), actions(), MANAGER, { load });
    const arrow = within(nav()).getByRole("button", { name: "Folders in Service 2026" });
    expect(arrow.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(arrow);
    expect(load).toHaveBeenCalledWith({ space: "shared", folderId: "t2", ownerId: null });
    expect(await within(nav()).findByRole("link", { name: "Riscani" })).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
    await userEvent.click(within(nav()).getByRole("button", { name: "Folders in Service 2026" }));
    expect(within(nav()).queryByRole("link", { name: "Riscani" })).toBeNull();
  });

  it("closes the branch again and says so when its folders can't be loaded", async () => {
    const load = vi.fn<LoadFolders>().mockResolvedValue({
      ok: false,
      problem: { type: "about:blank", title: "x", status: 500, code: "internal", requestId: "r1" },
    });
    render(view(), actions(), MANAGER, { load });
    await userEvent.click(within(nav()).getByRole("button", { name: "Folders in Service 2026" }));
    expect((await screen.findAllByText(/r1/)).length).toBeGreaterThan(0);
    expect(
      within(nav())
        .getByRole("button", { name: "Folders in Service 2026" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("shows another person's My Files to the Global Admin as read only", () => {
    render(
      view({
        space: "private",
        owner: { id: ION, name: "Ion Popa" },
        folder: null,
        path: [],
        level: "read",
      }),
      actions(),
      [],
      {
        tree: {
          ...TREE,
          owners: [
            { id: ION, name: "Ion Popa" },
            { id: ANA, name: null },
          ],
          levels: { [`owner:${ION}`]: [] },
        },
      },
    );
    expect(screen.getByRole("heading", { level: 1, name: "Ion Popa" })).toBeTruthy();
    expect(screen.getByText(/every download is recorded/)).toBeTruthy();
    expect(within(nav()).getByRole("link", { current: "page" }).getAttribute("href")).toBe(
      `/files/my?owner=${ION}`,
    );
    expect(within(nav()).getByRole("link", { name: "Former user" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    expect(screen.queryByRole("button", { name: "New Folder" })).toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("searches from the box above the list", async () => {
    render(view());
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Find in files" }),
      " act & 5 {Enter}",
    );
    expect(routerMock.push).toHaveBeenCalledWith("/files/shared?q=act%20%26%205");
  });

  it("shows search results with their place and no changes", async () => {
    const createdAt = "2026-12-13T10:00:00Z";
    render(
      view({
        folder: null,
        path: [],
        level: "read",
        search: { query: "act", more: true },
        folders: [{ id: "p1", name: "Acts", createdAt, level: null, space: "private" }],
        entries: [
          {
            id: "e1",
            createdAt,
            file: { name: "act.pdf", mimeType: "application/pdf", sizeBytes: 1 },
            place: { space: "shared", folder: { id: "f2", name: "Botanica" } },
          },
        ],
      }),
      actions(),
      [],
    );
    expect(screen.getByRole("heading", { level: 1, name: "Search: act" })).toBeTruthy();
    expect(within(list()).getByRole("link", { name: "Acts" }).getAttribute("href")).toBe(
      "/files/my?folder=p1",
    );
    expect(within(list()).getByRole("link", { name: "Botanica" }).getAttribute("href")).toBe(
      "/files/shared?folder=f2",
    );
    expect(screen.getByText(/Only the first 100/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Actions for act.pdf" }));
    expect(await screen.findByRole("menuitem", { name: "Download" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("opens a PDF in place, and still offers its download", async () => {
    render(view());
    await userEvent.click(screen.getByRole("button", { name: "plan.pdf" }));
    const dialog = await screen.findByRole("dialog", { name: "plan.pdf" });
    expect(
      within(dialog).getByRole("link", { name: "Open original" }).getAttribute("href"),
    ).toMatch(/^\/api\/v1\/files\/entries\/[^?]+\?view=1$/);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Actions for plan.pdf" }));
    const item = await screen.findByRole("menuitem", { name: "Download" });
    expect(item.hasAttribute("download")).toBe(true);
    expect(item.getAttribute("href")).not.toContain("view=1");
  });

  it("steps between files with the arrow keys, but not while a PDF is being scrolled", async () => {
    const file = { name: "photo.jpg", mimeType: "image/jpeg", sizeBytes: 10 };
    render(
      view({
        entries: [...view().entries, { id: "e4", createdAt: "2026-12-13T10:00:00Z", file }],
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "plan.pdf" }));
    const pages = await screen.findByRole("document", { name: "plan.pdf" });
    pages.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("dialog", { name: "plan.pdf" })).toBeTruthy();
    pages.blur();
    await userEvent.keyboard("{ArrowRight}");
    expect(await screen.findByRole("dialog", { name: "photo.jpg" })).toBeTruthy();
  });

  it("says when a search finds nothing", () => {
    render(
      view({
        folder: null,
        path: [],
        search: { query: "zz", more: false },
        folders: [],
        entries: [],
      }),
    );
    expect(screen.getByText("Nothing found")).toBeTruthy();
  });

  it("narrows the list to one type of files", async () => {
    render(view());
    await userEvent.click(screen.getByRole("combobox", { name: "Type of files" }));
    await userEvent.click(await screen.findByRole("option", { name: "Documents" }));
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
    await userEvent.click(screen.getByRole("combobox", { name: "Type of files" }));
    await userEvent.click(await screen.findByRole("option", { name: "Videos" }));
    expect(screen.getByText("No files of this type here")).toBeTruthy();
  });

  it("remembers tiles in this browser", async () => {
    render(view());
    await userEvent.click(screen.getByRole("button", { name: "Tiles" }));
    expect(screen.getByRole("button", { name: "Tiles" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(3);
    cleanup();
    render(view());
    expect(screen.getByRole("button", { name: "Tiles" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the tree in a drawer on a narrow screen", async () => {
    render(view());
    await userEvent.click(screen.getByRole("button", { name: "Folders" }));
    const drawer = await screen.findByRole("dialog", { name: "Folders" });
    await userEvent.click(within(drawer).getByRole("link", { name: "Projects 2026" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps an open branch fresh, and reads it when the server stops sending it", async () => {
    const load = vi
      .fn<LoadFolders>()
      .mockResolvedValue({ ok: true, data: [{ id: "f2", name: "Riscani", hasFolders: false }] });
    const screenAt = (v: FilesScreenView, tree: FilesTreeData) => (
      <ToastProvider>
        <FilesScreen
          view={v}
          tree={tree}
          loadFolders={load}
          rights={null}
          staff={[]}
          actions={actions()}
        />
      </ToastProvider>
    );
    const { rerender } = renderWithIntl(screenAt(view(), TREE));
    const arrow = () => within(nav()).getByRole("button", { name: "Folders in Projects 2026" });
    await userEvent.click(arrow());
    await userEvent.click(arrow());
    expect(load).not.toHaveBeenCalled();
    // To the top of Shared Files: the level is no longer sent, the branch stays open.
    rerender(screenAt(view({ folder: null, path: [] }), { ...TREE, levels: {} }));
    expect(await within(nav()).findByRole("link", { name: "Riscani" })).toBeTruthy();
    load.mockResolvedValue({ ok: true, data: [{ id: "f2", name: "Ciocana", hasFolders: false }] });
    rerender(screenAt(view({ folder: null, path: [] }), { ...TREE, levels: {} }));
    expect(await within(nav()).findByRole("link", { name: "Ciocana" })).toBeTruthy();
  });

  it("offers an external link to whoever manages the folder and may make links", async () => {
    const offered = async (v: FilesScreenView, mayLink: boolean) => {
      cleanup();
      render(v, actions(), MANAGER, { mayLink });
      await userEvent.click(screen.getByRole("button", { name: "Actions for plan.pdf" }));
      await screen.findByRole("menuitem", { name: "Download" });
      return screen.queryByRole("menuitem", { name: "External Link" }) !== null;
    };
    expect(await offered(view(), true)).toBe(true);
    expect(await offered(view(), false)).toBe(false);
    expect(await offered(view({ level: "delete" }), true)).toBe(false);
  });
});
