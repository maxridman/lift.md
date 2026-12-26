import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import { elevatorBoard } from "../articles/elevator-board";
import type { HelpArticleView, HelpScreenshotView } from "../engine/article";
import { HelpArticle } from "./help-article";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const shot = (devices: ("desktop" | "phone")[]): HelpScreenshotView => ({
  id: "board",
  caption: "The board, filtered",
  pictures: devices.map((device) => ({
    device,
    src: `/help/elevator-board/board.en.${device}.jpg`,
    width: 100,
    height: 100,
    markers: [{ n: 1, x: 0, y: 0, w: 0.5, h: 0.5 }],
  })),
});

const view = (screenshots: HelpScreenshotView[]): HelpArticleView => ({
  id: "elevator-board",
  section: "servicing",
  text: elevatorBoard.text.en,
  related: [],
  screenshots,
  guides: [],
});

describe("HelpArticle screenshots", () => {
  afterEach(cleanup);

  it("shows the desktop picture on wide screens and the phone one on small screens", () => {
    const { container } = renderWithIntl(
      <HelpArticle article={view([shot(["desktop", "phone"])])} />,
    );
    const desktop = container.querySelector<HTMLElement>("[data-device='desktop']")!;
    const phone = container.querySelector<HTMLElement>("[data-device='phone']")!;
    expect(desktop.className).toContain("max-sm:hidden");
    expect(phone.className).toContain("sm:hidden");
    expect(screen.getAllByText("The board, filtered")).toHaveLength(2);
  });

  it("shows a single picture on every screen", () => {
    const { container } = renderWithIntl(<HelpArticle article={view([shot(["desktop"])])} />);
    expect(
      container.querySelector<HTMLElement>("[data-device='desktop']")!.className,
    ).not.toContain("hidden");
  });

  it("shows no figure when the article has no screenshots", () => {
    const { container } = renderWithIntl(<HelpArticle article={view([])} />);
    expect(container.querySelector("figure")).toBeNull();
    expect(screen.getByText("What is on the screen")).toBeTruthy();
  });
});
