import { describe, expect, it } from "vitest";

import { PREVIEW_MARKER } from "./marker";
import { isPreviewEnabled, pageExtensions } from "./preview";

describe("preview isolation (ADR-030)", () => {
  it("compiles preview pages only when ENABLE_UI_PREVIEW=1", () => {
    expect(pageExtensions({ ENABLE_UI_PREVIEW: "1" })).toContain("preview.tsx");
    expect(pageExtensions({ ENABLE_UI_PREVIEW: "0" })).not.toContain("preview.tsx");
    expect(pageExtensions({})).not.toContain("preview.tsx");
  });

  it("always keeps the normal page extensions", () => {
    for (const env of [{}, { ENABLE_UI_PREVIEW: "1" }]) {
      expect(pageExtensions(env)).toEqual(expect.arrayContaining(["tsx", "ts"]));
    }
  });

  it("enables the preview at runtime only with the flag", () => {
    expect(isPreviewEnabled({ ENABLE_UI_PREVIEW: "1" })).toBe(true);
    expect(isPreviewEnabled({ ENABLE_UI_PREVIEW: "true" })).toBe(false);
    expect(isPreviewEnabled({})).toBe(false);
  });

  it("exposes a marker string that is unlikely to occur by accident", () => {
    expect(PREVIEW_MARKER).toMatch(/^__LIFT_PREVIEW_FIXTURE_[A-Z0-9]+__$/);
  });
});
