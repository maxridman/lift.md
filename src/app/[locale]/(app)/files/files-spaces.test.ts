import { describe, expect, it } from "vitest";

import type { PermissionCode } from "@/platform/actor";

import { filesSpacesFor, mayOpenSpace } from "./files-spaces";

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
});
