import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pathnameRef } from "../../../../tests/utils/navigation-mock";
import { renderWithIntl } from "../../../../tests/utils/render";
import { elevatorBoard } from "../articles/elevator-board";
import type { HelpArticleView } from "../engine/article";
import { HelpButton } from "./help-button";
import { HelpTabs, type LoadHelp } from "./help-tabs";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({ useSearchParams: () => search.current }));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const view: HelpArticleView = {
  id: "elevator-board",
  section: "servicing",
  text: elevatorBoard.text.en,
  related: [],
  screenshots: [],
  guides: [],
};

function renderTabs(load: LoadHelp, windowLabel: string | null = "Elevator Board") {
  return renderWithIntl(
    <HelpTabs windowLabel={windowLabel ?? undefined} load={load}>
      <p>the window itself</p>
    </HelpTabs>,
  );
}

describe("HelpTabs", () => {
  beforeEach(() => {
    pathnameRef.current = "/servicing/board";
    search.current = new URLSearchParams();
    window.history.replaceState(null, "", "/en/servicing/board");
  });
  afterEach(cleanup);

  it("shows the window under a tab named like its menu item, and loads no help", () => {
    const load = vi.fn<LoadHelp>();
    renderTabs(load);
    expect(screen.getByRole("tab", { name: "Elevator Board" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Help" })).toBeTruthy();
    expect(screen.getByText("the window itself")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });

  it("names the window tab Window when no menu item matches", () => {
    renderTabs(vi.fn<LoadHelp>(), null);
    expect(screen.getByRole("tab", { name: "Window" })).toBeTruthy();
  });

  it("opens Help by URL with the page's article, keeping the window mounted but hidden", async () => {
    search.current = new URLSearchParams("help=1");
    const load = vi.fn<LoadHelp>().mockResolvedValue({ ok: true, data: view });
    renderTabs(load);
    expect(await screen.findByRole("heading", { name: "Elevator Board", level: 1 })).toBeTruthy();
    expect(screen.getByRole("tabpanel", { name: "Help" })).toBeTruthy();
    expect(load).toHaveBeenCalledWith({ path: "/servicing/board" });
    expect(screen.getByText("What is on the screen")).toBeTruthy();
    expect(screen.getByText("the window itself").parentElement?.className).toContain("hidden");
    expect(screen.getByRole("link", { name: "All help articles" }).getAttribute("href")).toBe(
      "/help",
    );
  });

  it("puts the choice in the URL when a tab is clicked", async () => {
    renderTabs(vi.fn<LoadHelp>());
    await userEvent.click(screen.getByRole("tab", { name: "Help" }));
    expect(window.location.search).toBe("?help=1");
  });

  it("says the article is being written for a page without one", async () => {
    search.current = new URLSearchParams("help=1");
    renderTabs(vi.fn<LoadHelp>().mockResolvedValue({ ok: true, data: null }));
    expect(await screen.findByText("The article for this window is being written")).toBeTruthy();
  });

  it("offers a retry when loading fails", async () => {
    search.current = new URLSearchParams("help=1");
    const load = vi
      .fn<LoadHelp>()
      .mockResolvedValueOnce({
        ok: false,
        problem: {
          type: "about:blank",
          title: "x",
          status: 500,
          code: "internal",
          requestId: "r1",
        },
      })
      .mockResolvedValueOnce({ ok: true, data: view });
    renderTabs(load);
    expect(await screen.findByText("The help could not be loaded")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /retry|try again/i }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("What is on the screen")).toBeTruthy();
  });

  it("stays out of the way on the help centre itself", () => {
    pathnameRef.current = "/help";
    renderTabs(vi.fn<LoadHelp>());
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText("the window itself")).toBeTruthy();
  });

  it("shows no tabs in Files: its own button opens the help, and a button leads back", async () => {
    pathnameRef.current = "/files/shared";
    window.history.replaceState(null, "", "/en/files/shared?folder=f1");
    const load = vi.fn<LoadHelp>().mockResolvedValue({ ok: true, data: view });
    renderWithIntl(
      <HelpTabs windowLabel="Files" load={load}>
        <HelpButton />
      </HelpTabs>,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(window.location.search).toBe("?folder=f1&help=1");
    cleanup();
    search.current = new URLSearchParams("folder=f1&help=1");
    renderTabs(load, "Files");
    expect(await screen.findByText("What is on the screen")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back to Files" }));
    expect(window.location.search).toBe("?folder=f1");
  });
});
