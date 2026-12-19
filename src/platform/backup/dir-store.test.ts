import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";

import { createDirBlobStore } from "./dir-store";

describe("local copy of the off-site bucket (backup:fetch --from)", () => {
  let root: string;
  let outside: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "lift-backup-"));
    outside = await mkdtemp(path.join(tmpdir(), "lift-outside-"));
    await mkdir(path.join(root, "production/db/2026-12-19"), { recursive: true });
    await mkdir(path.join(root, "production/files/a"), { recursive: true });
    await writeFile(path.join(root, "production/db/2026-12-19/lift.dump.sealed"), "dump");
    await writeFile(path.join(root, "production/files/a/b.pdf.sealed"), "file");
    await writeFile(path.join(outside, "secret"), "nope");
    await symlink(path.join(outside, "secret"), path.join(root, "production/files/a/link.sealed"));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it("lists objects under a prefix with the bucket's key layout", async () => {
    const store = createDirBlobStore(root);
    const db = await store.list("production/db/");
    expect(db.map((o) => o.key)).toEqual(["production/db/2026-12-19/lift.dump.sealed"]);
    expect(db[0]!.lastModified).toBeInstanceOf(Date);
    const files = await store.list("production/files/");
    expect(files.map((o) => o.key)).toEqual(["production/files/a/b.pdf.sealed"]);
    expect(await store.list("staging/")).toEqual([]);
  });

  it("reads an object", async () => {
    const store = createDirBlobStore(root);
    expect(await text(await store.get("production/db/2026-12-19/lift.dump.sealed"))).toBe("dump");
  });

  it("refuses keys that leave the folder", async () => {
    const store = createDirBlobStore(root);
    for (const key of ["../secret", "/etc/passwd", "production/../../x", "a//b", ""]) {
      await expect(store.get(key)).rejects.toThrow(/key/);
    }
    await expect(store.get("production/files/a/link.sealed")).rejects.toThrow();
  });

  it("is read-only", async () => {
    const store = createDirBlobStore(root);
    await expect(store.remove("production/db/x")).rejects.toThrow(/read-only/);
  });
});
