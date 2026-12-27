import { describe, expect, it } from "vitest";

import { allows, effectiveLevel, type FolderAccessInput, LEVELS } from "./access";

const owner = "u-owner";
const other = "u-other";

const viewer = (over: Partial<FolderAccessInput["viewer"]> = {}): FolderAccessInput["viewer"] => ({
  userId: other,
  canPrivate: true,
  canShared: true,
  canManage: false,
  canReadPrivate: false,
  ...over,
});

describe("effectiveLevel (Files rights, ADR-070)", () => {
  it("gives private storage to its owner, and to nobody through files.manage", () => {
    const space = { space: "private" as const, ownerId: owner, grant: null };
    expect(effectiveLevel({ ...space, viewer: viewer({ userId: owner }) })).toBe("manage");
    expect(effectiveLevel({ ...space, viewer: viewer() })).toBeNull();
    expect(effectiveLevel({ ...space, viewer: viewer({ canManage: true }) })).toBeNull();
    expect(
      effectiveLevel({ ...space, viewer: viewer({ userId: owner, canPrivate: false }) }),
    ).toBeNull();
  });

  it("lets files.private.read_all read other people's private storage, and only read (ADR-111)", () => {
    const space = { space: "private" as const, ownerId: owner, grant: null };
    expect(effectiveLevel({ ...space, viewer: viewer({ canReadPrivate: true }) })).toBe("read");
    expect(
      effectiveLevel({ ...space, viewer: viewer({ userId: owner, canReadPrivate: true }) }),
    ).toBe("manage");
    // It says nothing about shared folders.
    expect(
      effectiveLevel({
        space: "shared",
        ownerId: null,
        grant: null,
        viewer: viewer({ canReadPrivate: true }),
      }),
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
  // Rows: the level held. Columns: the level an action asks for.
  it.each([
    ["read", [true, false, false, false]],
    ["write", [true, true, false, false]],
    ["delete", [true, true, true, false]],
    ["manage", [true, true, true, true]],
    [null, [false, false, false, false]],
  ] as const)("lets %s do what its level covers and nothing more", (held, expected) => {
    expect(LEVELS.map((needed) => allows(held, needed))).toEqual(expected);
  });
});
