import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ImageMarkers } from "./image-markers";

describe("ImageMarkers", () => {
  const markers = [
    { n: 2, x: 0.5, y: 0.25, w: 0.2, h: 0.1 },
    { n: 1, x: 0.1, y: 0.05, w: 0.3, h: 0.08 },
  ];

  it("shows the picture with its size, so the page doesn't jump while it loads", () => {
    render(
      <ImageMarkers src="/help/a/b.jpg" alt="The board" width={1440} height={900} markers={[]} />,
    );
    const img = screen.getByRole("img", { name: "The board" });
    expect(img.getAttribute("src")).toBe("/help/a/b.jpg");
    expect(img.getAttribute("width")).toBe("1440");
    expect(img.getAttribute("height")).toBe("900");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  it("puts a numbered box over each part, in number order, placed in percent of the picture", () => {
    const { container } = render(
      <ImageMarkers src="/x.jpg" alt="x" width={100} height={100} markers={markers} />,
    );
    const boxes = [...container.querySelectorAll<HTMLElement>("[data-marker]")];
    expect(boxes.map((b) => b.dataset.marker)).toEqual(["1", "2"]);
    expect(boxes[1]!.style.left).toBe("50%");
    expect(boxes[1]!.style.top).toBe("25%");
    expect(boxes[1]!.style.width).toBe("20%");
    expect(boxes[1]!.style.height).toBe("10%");
    expect(boxes[0]!.textContent).toBe("1");
  });

  it("puts the number inside a box that touches the picture's left or top edge, so it isn't cut off", () => {
    const { container } = render(
      <ImageMarkers
        src="/x.jpg"
        alt="x"
        width={100}
        height={100}
        markers={[
          { n: 1, x: 0, y: 0.3, w: 0.5, h: 0.2 },
          { n: 2, x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
        ]}
      />,
    );
    const badge = (n: number) =>
      container.querySelector<HTMLElement>(`[data-marker="${n}"] > span`)!.className;
    expect(badge(1)).toContain("start-0.5");
    expect(badge(1)).toContain("-top-2.5");
    expect(badge(2)).toContain("-start-2.5");
  });

  it("keeps the numbers out of the accessible name: the text list beside it explains them", () => {
    const { container } = render(
      <ImageMarkers src="/x.jpg" alt="x" width={100} height={100} markers={markers} />,
    );
    expect(
      container.querySelector("[data-marker]")!.closest("[aria-hidden='true']"),
    ).not.toBeNull();
  });

  it("leaves the picture unnamed when its caption already says the same", () => {
    const { container } = render(
      <ImageMarkers src="/x.jpg" alt="Same" caption="Same" width={1} height={1} markers={[]} />,
    );
    expect(container.querySelector("img")!.getAttribute("alt")).toBe("");
    expect(screen.getByText("Same").tagName).toBe("FIGCAPTION");
  });
});
