import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { routerMock } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import { type BinActions, BinScreen } from "./bin-screen";
import type { BinScreenView, FilesTreeData } from "./types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/files/bin",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const TREE: FilesTreeData = {
  own: [],
  shared: [{ id: "t1", name: "Team", hasFolders: false }],
  owners: null,
  bin: true,
  links: true,
  levels: {},
};
const item = (over: Partial<BinScreenView["items"][number]>): BinScreenView["items"][number] => ({
  kind: "file",
  id: "e1",
  space: "private",
  name: "act.pdf",
  mimeType: "application/pdf",
  from: null,
  deletedAt: "2026-12-20T10:00:00Z",
  deletedBy: null,
  daysLeft: 23,
  needsFolder: false,
  ...over,
});
const FOLDER = item({
  kind: "folder",
  id: "f1",
  space: "shared",
  name: "Acts",
  mimeType: null,
  from: "Team",
  deletedBy: "Ana Rusu",
  daysLeft: 1,
});

const actions = (): BinActions => ({
  restoreFolder: vi.fn().mockResolvedValue({ ok: true, data: { name: "Acts (2)" } }),
  restoreEntry: vi.fn().mockResolvedValue({ ok: true, data: null }),
});
const show = (view: Partial<BinScreenView>, a = actions()) => {
  renderWithIntl(
    <ToastProvider>
      <BinScreen
        view={{ items: [], more: false, folders: [], ...view }}
        tree={TREE}
        loadFolders={vi.fn()}
        actions={a}
      />
    </ToastProvider>,
  );
  return a;
};

describe("BinScreen", () => {
  beforeEach(() => routerMock.refresh.mockClear());

  it("says where each item was, who deleted it and how long it stays", () => {
    show({ items: [FOLDER, item({})], more: true });
    const rows = within(screen.getByRole("list", { name: "Deleted folders and files" }));
    expect(rows.getByText("From: Shared Files / Team")).toBeInTheDocument();
    expect(rows.getByText("Deleted by Ana Rusu")).toBeInTheDocument();
    expect(rows.getByText(/1 day left/)).toBeInTheDocument();
    expect(rows.getByText("From: My Files")).toBeInTheDocument();
    expect(rows.getByText(/23 days left/)).toBeInTheDocument();
    expect(screen.getByText(/Only the newest 200/)).toBeInTheDocument();
    // The bin is the open place in the tree.
    expect(screen.getByRole("link", { name: "Bin" })).toHaveAttribute("aria-current", "page");
  });

  it("restores a folder and says the name it got", async () => {
    const a = show({ items: [FOLDER] });
    await userEvent.click(screen.getByRole("button", { name: "Restore Acts" }));
    expect(a.restoreFolder).toHaveBeenCalledWith({ folderId: "f1", toFolderId: null });
    expect(await screen.findByText("Acts (2) restored")).toBeInTheDocument();
    expect(routerMock.refresh).toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Bin" })).toHaveFocus();
  });

  it("asks for a shared folder when the item's own is gone", async () => {
    const a = show({
      items: [item({ space: "shared", from: "Gone", needsFolder: true })],
      folders: [{ id: "t1", name: "Team" }],
    });
    await userEvent.click(screen.getByRole("button", { name: "Restore act.pdf" }));
    expect(a.restoreEntry).not.toHaveBeenCalled();
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole("button", { name: "Restore" })).toBeDisabled();
    await userEvent.click(dialog.getByRole("combobox", { name: "Shared folder" }));
    await userEvent.click(await screen.findByRole("option", { name: "Team" }));
    await userEvent.click(dialog.getByRole("button", { name: "Restore" }));
    expect(a.restoreEntry).toHaveBeenCalledWith({ entryId: "e1", toFolderId: "t1" });
    await waitFor(() => expect(screen.getByText("act.pdf restored")).toBeInTheDocument());
  });

  it("explains when there is no folder to put it in", async () => {
    show({ items: [item({ space: "shared", needsFolder: true, name: null })] });
    await userEvent.click(screen.getByRole("button", { name: "Restore File without a name" }));
    expect(await screen.findByText(/no shared folder you can edit/)).toBeInTheDocument();
  });

  it("shows an empty bin", () => {
    show({});
    expect(screen.getByText("The bin is empty")).toBeInTheDocument();
    // The on-screen guide points here, whether or not there is something to restore.
    expect(screen.getByRole("group", { name: "Bin" })).toHaveAttribute("data-guide", "files.bin");
  });
});
