import { cleanup, render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { hasRemoteImages, SafeHtmlFrame } from "./safe-html-frame";

const html = '<p>Hi</p><img data-remote-src="https://track.example/p.gif" />';

describe("SafeHtmlFrame", () => {
  beforeEach(cleanup);

  it("sandboxes without scripts and loads no remote images until asked", () => {
    const { container } = render(<SafeHtmlFrame html={html} title="Message" />);
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("title")).toBe("Message");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-forms");
    const doc = frame.getAttribute("srcdoc")!;
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("img-src data:;");
    expect(doc).not.toContain(' src="https://track.example');
  });

  it("loads remote images after Show Images", () => {
    const { container } = render(<SafeHtmlFrame html={html} title="Message" showImages />);
    const doc = container.querySelector("iframe")!.getAttribute("srcdoc")!;
    expect(doc).toContain(' src="https://track.example/p.gif"');
    expect(doc).toContain("img-src data: https:");
  });

  it("tells whether a message has remote images", () => {
    expect(hasRemoteImages(html)).toBe(true);
    expect(hasRemoteImages("<p>x</p>")).toBe(false);
  });
});
