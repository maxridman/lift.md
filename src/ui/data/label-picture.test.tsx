import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LabelPicture } from "./label-picture";

describe("LabelPicture", () => {
  it("draws the sticker's texts and QR modules under an accessible name", () => {
    const { container } = render(
      <LabelPicture
        title="Printed sticker 1"
        label={{
          width: 560,
          height: 256,
          texts: [{ x: 200, y: 30, size: 40, text: "L-000001" }],
          qrs: [{ x: 10, y: 10, scale: 7, rows: ["10", "01"] }],
        }}
      />,
    );
    const picture = screen.getByRole("img", { name: "Printed sticker 1" });
    expect(picture.getAttribute("viewBox")).toBe("0 0 560 256");
    expect(screen.getByText("L-000001")).toBeDefined();
    const d = container.querySelector("path")!.getAttribute("d")!;
    expect(d.match(/M/g)).toHaveLength(2);
  });
});
