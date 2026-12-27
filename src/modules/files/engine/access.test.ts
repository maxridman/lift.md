import { describe, expect, it } from "vitest";

import { allows, effectiveLevel, type FolderAccessInput, GRANTABLE_LEVELS } from "./access";

const owner = "u-owner";
const other = "u-other";

const viewer = (over: Partial<FolderAccessInput["viewer"]> = {}): FolderAccessInput["viewer"] => ({
  userId: other,
  canPrivate: true,
  canShared: true,
  canManage: false,
  ...over,
});

describe("effectiveLevel (Files rights, ADR-070)", () => {
  it("gives private storage to its owner only, never to the Global Admin", () => {
    const space = { space: "private" as const, ownerId: owner, grant: null };
    expect(effectiveLevel({ ...space, viewer: viewer({ userId: owner }) })).toBe("manage");
    expect(effectiveLevel({ ...space, viewer: viewer() })).toBeNull();
    expect(effectiveLevel({ ...space, viewer: viewer({ canManage: true }) })).toBeNull();
    expect(
      effectiveLevel({ ...space, viewer: viewer({ userId: owner, canPrivate: false }) }),
    ).toBeNull();
  });

  it("gives a shared folder the level granted on it", () => {
    const shared = (grant: "read" | "write" | "manage" | null) => ({
      space: "shared" as const,
      ownerId: null,
      grant,
    });
    expect(effectiveLevel({ ...shared("read"), viewer: viewer() })).toBe("read");
    expect(effectiveLevel({ ...shared("write"), viewer: viewer() })).toBe("write");
    expect(effectiveLevel({ ...shared(null), viewer: viewer() })).toBeNull();
    // No files.shared, no access even with a grant.
    expect(
      effectiveLevel({ ...shared("manage"), viewer: viewer({ canShared: false }) }),
    ).toBeNull();
  });

  it("lets files.manage manage every shared folder (Max: the Global Admin edits any rules)", () => {
    expect(
      effectiveLevel({
        space: "shared",
        ownerId: null,
        grant: null,
        viewer: viewer({ canManage: true, canShared: false }),
      }),
    ).toBe("manage");
  });
});

describe("allows", () => {
  it("orders read < write < delete < manage", () => {
    expect(allows("read", "read")).toBe(true);
    expect(allows("read", "write")).toBe(false);
    expect(allows("write", "read")).toBe(true);
    expect(allows("write", "manage")).toBe(false);
    expect(allows("manage", "write")).toBe(true);
    expect(allows(null, "read")).toBe(false);
  });

  it("already understands the delete level, so the next release can run beside this one", () => {
    expect(allows("delete", "read")).toBe(true);
    expect(allows("delete", "write")).toBe(true);
    expect(allows("delete", "manage")).toBe(false);
    expect(allows("manage", "delete")).toBe(true);
    expect(allows("write", "delete")).toBe(false);
  });

  it("does not let a manager give the delete level yet", () => {
    expect(GRANTABLE_LEVELS).toEqual(["read", "write", "manage"]);
  });
});
