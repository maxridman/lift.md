import { describe, expect, it } from "vitest";

import { mirrorPlan } from "./mirror";

/** The files bucket is mirrored off-site, encrypted; nothing is ever deleted from the mirror. */
describe("mirrorPlan", () => {
  const at = (iso: string) => new Date(iso);

  it("copies what the mirror lacks or holds an older copy of, under files/", () => {
    const source = [
      { key: "a.pdf", lastModified: at("2026-12-01T10:00:00Z") },
      { key: "b/c.jpg", lastModified: at("2026-12-02T10:00:00Z") },
      { key: "d.xlsx", lastModified: at("2026-12-03T10:00:00Z") },
    ];
    const mirror = [
      { key: "files/a.pdf.sealed", lastModified: at("2026-12-01T11:00:00Z") },
      { key: "files/d.xlsx.sealed", lastModified: at("2026-12-01T09:00:00Z") },
      { key: "files/gone.pdf.sealed", lastModified: at("2026-11-01T09:00:00Z") },
    ];
    expect(mirrorPlan(source, mirror)).toEqual([
      { source: "b/c.jpg", target: "files/b/c.jpg.sealed" },
      { source: "d.xlsx", target: "files/d.xlsx.sealed" },
    ]);
  });
});
