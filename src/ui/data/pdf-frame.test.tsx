import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { PdfFrame } from "./pdf-frame";

const pdf = vi.hoisted(() => ({
  getDocument: vi.fn(),
  render: vi.fn(),
  GlobalWorkerOptions: { workerSrc: "" },
}));

vi.mock("pdfjs-dist", () => ({
  version: "6.5.438",
  GlobalWorkerOptions: pdf.GlobalWorkerOptions,
  getDocument: pdf.getDocument,
}));

class FakeResizeObserver {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe() {
    this.cb([{ contentRect: { width: 600 } } as ResizeObserverEntry], this as never);
  }
  disconnect() {}
  unobserve() {}
}

function fakeDocument(numPages: number) {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 850 * scale }),
    render: (params: unknown) => {
      pdf.render(params);
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  };
  return { numPages, getPage: vi.fn(async () => page) };
}

describe("PdfFrame", () => {
  beforeEach(() => {
    cleanup();
    pdf.getDocument.mockReset();
    pdf.render.mockReset();
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });

  it("draws every page with pdf.js, whatever PDF program the computer has", async () => {
    pdf.getDocument.mockReturnValue({
      promise: Promise.resolve(fakeDocument(2)),
      destroy: vi.fn(async () => {}),
    });
    renderWithIntl(
      <PdfFrame src="/api/v1/files/f1?view=1" title="SW-2026-00001" openLabel="Open PDF" />,
    );
    expect(await screen.findByRole("img", { name: "Page 2 of 2" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Page 1 of 2" })).toBeInTheDocument();
    expect(screen.getByRole("document", { name: "SW-2026-00001" })).toBeInTheDocument();
    expect(screen.getByText("2 pages")).toBeInTheDocument();
    expect(pdf.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/api/v1/files/f1?view=1" }),
    );
    expect(pdf.GlobalWorkerOptions.workerSrc).toBe("/pdf/pdf.worker.min.mjs?v=6.5.438");
    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(2));
    // No browser plug-in involved: no frame.
    expect(document.querySelector("iframe")).toBeNull();
    const link = screen.getByRole("link", { name: "Open PDF" });
    expect(link).toHaveAttribute("href", "/api/v1/files/f1?view=1");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("zooms between 50% and 200%", async () => {
    const user = userEvent.setup();
    pdf.getDocument.mockReturnValue({
      promise: Promise.resolve(fakeDocument(1)),
      destroy: vi.fn(async () => {}),
    });
    renderWithIntl(<PdfFrame src="/f" title="SW" openLabel="Open PDF" />);
    await screen.findByRole("img", { name: "Page 1 of 1" });
    expect(screen.getByText("100%")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  it("falls back to the browser's own viewer when pdf.js can't open the file", async () => {
    pdf.getDocument.mockReturnValue({
      promise: Promise.reject(new Error("blocked")),
      destroy: vi.fn(async () => {}),
    });
    renderWithIntl(<PdfFrame src="/api/v1/files/f1?view=1" title="SW-1" openLabel="Open PDF" />);
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("/api/v1/files/f1?view=1");
    expect(frame.getAttribute("title")).toBe("SW-1");
    expect(screen.getByRole("link", { name: "Open PDF" })).toBeInTheDocument();
  });
});
