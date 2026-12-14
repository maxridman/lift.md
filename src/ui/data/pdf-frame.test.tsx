import { cleanup, render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { PdfFrame } from "./pdf-frame";

describe("PdfFrame", () => {
  beforeEach(cleanup);

  it("shows the PDF in a titled frame and offers a link for phones", () => {
    const { container, getByRole } = render(
      <PdfFrame src="/api/v1/files/f1?view=1" title="SW-2026-00001" openLabel="Open PDF" />,
    );
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("/api/v1/files/f1?view=1");
    expect(frame.getAttribute("title")).toBe("SW-2026-00001");
    expect(frame.hasAttribute("sandbox")).toBe(false);
    const link = getByRole("link", { name: "Open PDF" });
    expect(link.getAttribute("href")).toBe("/api/v1/files/f1?view=1");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
