import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { newLinkPassword } from "./link-password";
import { LinkDialog } from "./link-dialog";
import { LinksScreen } from "./links-screen";
import { PublicLink, type PublicLinkView } from "./public-link";
import type { FilesTreeData, LinksScreenView } from "./types";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const TREE: FilesTreeData = {
  own: [],
  shared: null,
  owners: null,
  links: true,
  bin: true,
  levels: {},
};
type Item = LinksScreenView["items"][number];
const item = (over: Partial<Item> = {}): Item => ({
  id: "l1",
  kind: "file",
  name: "plan.pdf",
  mimeType: "application/pdf",
  recipient: "Notary",
  author: null,
  expiresAt: "2027-01-05T10:00:00Z",
  state: "active",
  downloads: 2,
  lastDownload: "2026-12-28T10:00:00Z",
  ...over,
});
const done = () => vi.fn().mockResolvedValue({ ok: true, data: null });
const show = (items: Item[], close = done()) =>
  renderWithIntl(
    <ToastProvider>
      <LinksScreen
        view={{ items, more: false }}
        tree={TREE}
        loadFolders={async () => ({ ok: true, data: [] })}
        close={close}
      />
    </ToastProvider>,
  );

describe("LinksScreen", () => {
  it("shows for whom each link is, whether it works and how often it was used", () => {
    show([
      item(),
      item({ id: "l2", name: null, state: "stopped", downloads: 0, author: "Ion Popa" }),
      item({ id: "l3", name: "old.pdf", state: "locked" }),
    ]);
    const rows = within(screen.getByRole("list", { name: "Links" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("For: Notary");
    expect(rows[0]).toHaveTextContent("Works");
    expect(rows[0]).toHaveTextContent("2 downloads");
    expect(rows[1]).toHaveTextContent("File not available");
    expect(rows[1]).toHaveTextContent("made by Ion Popa");
    expect(rows[1]).toHaveTextContent("No downloads");
    // An ended link has nothing left to close.
    expect(within(rows[2]!).queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "My Links" })).toHaveAttribute("aria-current", "page");
  });

  it("asks before closing a link", async () => {
    const close = done();
    show([item()], close);
    await userEvent.click(screen.getByRole("button", { name: "Close the link to plan.pdf" }));
    expect(close).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Close the link to plan.pdf?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Close Link" }));
    await waitFor(() => expect(close).toHaveBeenCalledWith({ linkId: "l1" }));
  });

  it("says how to make the first one", () => {
    show([]);
    expect(screen.getByText("You have no links")).toBeInTheDocument();
  });
});

describe("LinkDialog", () => {
  const open = (create = vi.fn()) => {
    renderWithIntl(
      <ToastProvider>
        <LinkDialog
          subject={{ kind: "folder", id: "f1", name: "Drawings" }}
          create={create}
          onClose={vi.fn()}
        />
      </ToastProvider>,
    );
    return create;
  };

  it("wants to know for whom, and a password of ten characters", async () => {
    const create = open();
    expect(screen.getByText(/also what is added later/)).toBeInTheDocument();
    const password = screen.getByLabelText(/^Password/);
    await userEvent.clear(password);
    await userEvent.type(password, "short");
    await userEvent.click(screen.getByRole("button", { name: "Create Link" }));
    expect(screen.getByText("Say who the link is for")).toBeInTheDocument();
    expect(password).toBeInvalid();
    expect(create).not.toHaveBeenCalled();
  });

  it("shows the address and the password once the link is made", async () => {
    const token = "t".repeat(43);
    const create = open(
      vi.fn().mockResolvedValue({ ok: true, data: { token, expiresAt: "2027-01-05T10:00:00Z" } }),
    );
    const password = (screen.getByLabelText(/^Password/) as HTMLInputElement).value;
    await userEvent.type(screen.getByLabelText(/^For Whom/), " Notary ");
    await userEvent.click(screen.getByRole("button", { name: "Create Link" }));
    expect(await screen.findByLabelText("Link")).toHaveValue(
      `${window.location.origin}/en/s/${token}`,
    );
    expect(screen.getByLabelText("Password")).toHaveValue(password);
    expect(create).toHaveBeenCalledWith({
      kind: "folder",
      id: "f1",
      recipient: "Notary",
      password,
      days: 7,
    });
  });
});

describe("newLinkPassword", () => {
  it("gives four groups of four easy characters, different every time", () => {
    const some = Array.from({ length: 50 }, newLinkPassword);
    for (const p of some) expect(p).toMatch(/^([a-hjkmnp-z2-9]{4}-){3}[a-hjkmnp-z2-9]{4}$/);
    expect(new Set(some).size).toBe(50);
  });
});

describe("PublicLink", () => {
  const TOKEN = "t".repeat(43);
  const page = (view: PublicLinkView, notice: "wrong" | "file" | null = null) =>
    renderWithIntl(<PublicLink token={TOKEN} view={view} notice={notice} />);
  const OPEN: PublicLinkView = {
    status: "open",
    expiresAt: "2027-01-05T10:00:00Z",
    name: "Drawings",
    path: [
      { id: "f1", name: "Drawings" },
      { id: "f2", name: "Acts" },
    ],
    folders: [{ id: "f3", name: "Signed" }],
    files: [{ id: "e1", name: "act.pdf", mimeType: "application/pdf", sizeBytes: 2048 }],
  };

  it("asks for the password in a form that needs no scripts", () => {
    const { container } = page({ status: "locked" }, "wrong");
    const form = container.querySelector("form")!;
    expect(form).toHaveAttribute("method", "post");
    expect(form).toHaveAttribute("action", `/api/v1/public/links/${TOKEN}`);
    expect(form.elements.namedItem("locale")).toHaveValue("en");
    expect(screen.getByText("The password is wrong")).toBeInTheDocument();
  });

  it("lists the open folder with the way back up", () => {
    page(OPEN, "file");
    expect(screen.getByRole("heading", { level: 1, name: "Acts" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Drawings" })).toHaveAttribute("href", `/s/${TOKEN}`);
    expect(screen.getByRole("link", { name: "Signed" })).toHaveAttribute(
      "href",
      `/s/${TOKEN}?folder=f3`,
    );
    expect(screen.getByRole("link", { name: "Download act.pdf" })).toHaveAttribute(
      "href",
      `/api/v1/public/links/${TOKEN}/files/e1?l=en`,
    );
    expect(screen.getByText("This file isn't available now")).toBeInTheDocument();
  });

  it("says one thing about every link that doesn't open", () => {
    page({ status: "gone" });
    expect(screen.getByText("This link doesn't work")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
