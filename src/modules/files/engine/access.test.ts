import { describe, expect, it } from "vitest";

import { allows, effectiveLevel, type FolderAccessInput } from "./access";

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
  it("orders read < write < manage", () => {
    expect(allows("read", "read")).toBe(true);
    expect(allows("read", "write")).toBe(false);
    expect(allows("write", "read")).toBe(true);
    expect(allows("write", "manage")).toBe(false);
    expect(allows("manage", "write")).toBe(true);
    expect(allows(null, "read")).toBe(false);
  });
});
