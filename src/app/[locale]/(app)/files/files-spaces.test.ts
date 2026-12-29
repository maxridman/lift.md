import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import { filesSpacesFor, mayOpenBin, mayOpenLinks, mayOpenSpace } from "./files-spaces";

const holding =
  (...codes: PermissionCode[]) =>
  (p: PermissionCode) =>
    codes.includes(p);

describe("Files window sections", () => {
  it("shows My Files then Shared Files to someone with both", () => {
    expect(filesSpacesFor(holding("files.private", "files.shared")).map((s) => s.href)).toEqual([
      "/files/my",
      "/files/shared",
    ]);
  });

  it("lands a Shared Files manager without own storage on Shared Files", () => {
    const holds = holding("files.manage");
    expect(filesSpacesFor(holds).map((s) => s.href)).toEqual(["/files/shared"]);
    expect(mayOpenSpace(holds, "private")).toBe(false);
    expect(mayOpenSpace(holds, "shared")).toBe(true);
  });

  it("opens My Files to someone who may only read other people's", () => {
    expect(mayOpenSpace(holding("files.private.read_all"), "private")).toBe(true);
  });

  it("opens nothing without a files permission", () => {
    expect(filesSpacesFor(holding("tasks.work"))).toEqual([]);
  });

  it("gives a bin to whoever can delete, not to a reader of other people's files", () => {
    for (const p of ["files.private", "files.shared", "files.manage"] as const) {
      expect(mayOpenBin(holding(p))).toBe(true);
    }
    expect(mayOpenBin(holding("files.private.read_all"))).toBe(false);
  });

  it("gives My Links to whoever makes links or manages all shared folders", () => {
    expect(mayOpenLinks(holding("files.link.create"))).toBe(true);
    expect(mayOpenLinks(holding("files.manage"))).toBe(true);
    expect(mayOpenLinks(holding("files.private"))).toBe(false);
  });
});
