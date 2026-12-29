import { readFileSync } from "node:fs";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import { beginUpload } from "../../src/modules/documents";
import {
  addFiles,
  createFolder,
  deleteEntry,
  deleteFolder,
  entryDownload,
  listFolder,
  listPrivateOwners,
  listRights,
  PRIVATE_FILES,
  removeRight,
  listSubfolders,
  renameFolder,
  searchFiles,
  setRight,
  SHARED_FILES,
} from "../../src/modules/files";
import { syncCatalog } from "../../src/modules/identity";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Files (M9, ADR-070, ADR-111): My Files is its owner's, and the Global Admin
 * may read it (files.private.read_all, each download audited), shared folders follow the rights on their top folder
 * (read lists and downloads, write uploads and renames, delete also bins,
 * manage sets rights),
 * files.manage manages every shared folder, and every change is audited
 * without names.
 */
describeWithDb("files", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ana: UserActor;
  let ion: UserActor;
  let dan: UserActor;
  let admin: UserActor;
  let globalAdmin: UserActor;
  const storage = createFakeStorage();
  const STAFF: PermissionCode[] = ["files.private", "files.shared"];

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "office",
    permissions: new Set(perms),
    requestId: newId(),
  });

  async function upload(owner: UserActor, name = "act.pdf", status = "verified") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`files/${id}`}, ${name}, 'application/pdf', 10, ${"c".repeat(64)}, 'files', ${owner.userId}, ${status}, 'clean')`);
    return id;
  }

  const audit = async (id: string) =>
    (
      await db.execute<{ action: string; after: unknown }>(
        sql`SELECT action, after FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    ana = actor(await createUser(db, { role: "accounting" }), STAFF);
    ion = actor(await createUser(db, { role: "accounting" }), STAFF);
    dan = actor(await createUser(db, { role: "accounting" }), STAFF);
    admin = actor(await createUser(db, { role: "admin" }), [...STAFF, "files.manage"]);
    globalAdmin = actor(await createUser(db, { role: "global_admin" }), [
      ...STAFF,
      "files.manage",
      "files.private.read_all",
    ]);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("keeps My Files from colleagues and from the Administrator, who manages Shared Files", async () => {
    const { id: folderId } = await createFolder(db, ana, { space: "private", name: "Contracts" });
    const fileId = await upload(ana);
    const { ids } = await addFiles(db, ana, { space: "private", folderId, fileIds: [fileId] });

    const mine = await listFolder(db, ana, { space: "private", folderId });
    expect(mine.level).toBe("manage");
    expect(mine.entries.map((e) => e.file?.name)).toEqual(["act.pdf"]);
    expect(mine.path.map((p) => p.name)).toEqual(["Contracts"]);
    expect((await listFolder(db, ana, { space: "private" })).folders.map((f) => f.name)).toEqual([
      "Contracts",
    ]);

    // Another user's top of My Files is their own, empty one.
    expect((await listFolder(db, admin, { space: "private" })).folders).toEqual([]);
    await expect(listFolder(db, admin, { space: "private", folderId })).rejects.toThrow(NotFound);
    await expect(entryDownload(db, admin, storage, { entryId: ids[0]! })).rejects.toThrow(NotFound);
    await expect(deleteEntry(db, ion, { entryId: ids[0]! })).rejects.toThrow(NotFound);

    const link = await entryDownload(db, ana, storage, { entryId: ids[0]! });
    expect(link.originalName).toBe("act.pdf");
    // A PDF downloads, and opens in place only for the CRM's viewer.
    const presign = vi.spyOn(storage, "presignGet");
    await entryDownload(db, ana, storage, { entryId: ids[0]! });
    await entryDownload(db, ana, storage, { entryId: ids[0]! }, { preview: true });
    expect(presign.mock.calls.map(([, o]) => o.contentDisposition.split(";")[0])).toEqual([
      "attachment",
      "inline",
    ]);
    presign.mockRestore();

    // Audit rows carry no names.
    const rows = await audit(folderId);
    expect(rows.map((r) => r.action)).toEqual(["files.folder.create"]);
    expect(JSON.stringify(rows)).not.toContain("Contracts");
  });

  it("follows the rights on a shared top folder in every folder inside it", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Projects 2026" });
    const { id: sub } = await createFolder(db, ana, {
      space: "shared",
      parentId: top,
      name: "Botanica",
    });
    // The creator manages it; others don't see it yet.
    expect(
      (await listFolder(db, ana, { space: "shared" })).folders.map((f) => [f.name, f.level]),
    ).toEqual([["Projects 2026", "manage"]]);
    expect((await listFolder(db, ion, { space: "shared" })).folders).toEqual([]);
    await expect(listFolder(db, ion, { space: "shared", folderId: sub })).rejects.toThrow(NotFound);

    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "read" });
    await setRight(db, ana, { folderId: top, userId: dan.userId, level: "write" });

    // Read: list and download, nothing else.
    const fileByDan = await upload(dan, "plan.pdf");
    const { ids } = await addFiles(db, dan, {
      space: "shared",
      folderId: sub,
      fileIds: [fileByDan],
    });
    const seen = await listFolder(db, ion, { space: "shared", folderId: sub });
    expect(seen.level).toBe("read");
    expect(seen.path.map((p) => p.name)).toEqual(["Projects 2026", "Botanica"]);
    expect(seen.entries.map((e) => e.file?.name)).toEqual(["plan.pdf"]);
    await entryDownload(db, ion, storage, { entryId: ids[0]! });
    const fileByIon = await upload(ion);
    await expect(
      addFiles(db, ion, { space: "shared", folderId: sub, fileIds: [fileByIon] }),
    ).rejects.toThrow(Forbidden);
    await expect(deleteEntry(db, ion, { entryId: ids[0]! })).rejects.toThrow(Forbidden);
    await expect(
      createFolder(db, ion, { space: "shared", parentId: sub, name: "x" }),
    ).rejects.toThrow(Forbidden);

    // Write: upload, make subfolders and rename inside, but not rights or the top folder.
    await createFolder(db, dan, { space: "shared", parentId: sub, name: "Photos" });
    await expect(
      setRight(db, dan, { folderId: top, userId: ion.userId, level: "write" }),
    ).rejects.toThrow(Forbidden);
    await expect(
      renameFolder(db, dan, { space: "shared", folderId: top, name: "Mine" }),
    ).rejects.toThrow(Forbidden);
    await renameFolder(db, dan, { space: "shared", folderId: sub, name: "Botanica 3" });

    // Rights are set on top folders only.
    await expect(listRights(db, ana, { folderId: sub })).rejects.toThrow(NotFound);
    expect((await listRights(db, ana, { folderId: top })).map((g) => g.level).sort()).toEqual([
      "manage",
      "read",
      "write",
    ]);

    // Removing a right hides the folder again.
    await removeRight(db, ana, { folderId: top, userId: ion.userId });
    await expect(listFolder(db, ion, { space: "shared", folderId: sub })).rejects.toThrow(NotFound);

    // A wrong space is a 404, not a way in.
    await expect(listFolder(db, dan, { space: "private", folderId: sub })).rejects.toThrow(
      NotFound,
    );
  });

  it("lets an edit right change but not delete, and a delete right do both (ADR-111)", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Split rights" });
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "write" });
    await setRight(db, ana, { folderId: top, userId: dan.userId, level: "delete" });

    const { id: sub } = await createFolder(db, ion, { space: "shared", parentId: top, name: "In" });
    await renameFolder(db, ion, { space: "shared", folderId: sub, name: "Inside" });
    // Not even what they made or uploaded themselves.
    const { ids } = await addFiles(db, ion, {
      space: "shared",
      folderId: top,
      fileIds: [await upload(ion)],
    });
    await expect(deleteEntry(db, ion, { entryId: ids[0]! })).rejects.toThrow(Forbidden);
    await expect(deleteFolder(db, ion, { space: "shared", folderId: sub })).rejects.toThrow(
      Forbidden,
    );

    await deleteEntry(db, dan, { entryId: ids[0]! });
    await deleteFolder(db, dan, { space: "shared", folderId: sub });
    const left = await listFolder(db, ana, { space: "shared", folderId: top });
    expect([left.entries, left.folders]).toEqual([[], []]);

    // The top folder and the rights stay with its managers.
    await expect(deleteFolder(db, dan, { space: "shared", folderId: top })).rejects.toThrow(
      Forbidden,
    );
    await expect(listRights(db, dan, { folderId: top })).rejects.toThrow(Forbidden);
    await deleteFolder(db, ana, { space: "shared", folderId: top });
    await expect(listFolder(db, dan, { space: "shared", folderId: top })).rejects.toThrow(NotFound);
  });

  it("keeps deleting for everyone who could edit before the split (migration 0120)", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Before split" });
    await setRight(db, ana, { folderId: top, userId: dan.userId, level: "write" });
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "read" });
    const statement = readFileSync("drizzle/0120_files_split_delete_right.sql", "utf8");
    await db.execute(sql.raw(statement));
    const levels = new Map(
      (await listRights(db, ana, { folderId: top })).map((g) => [g.userId, g.level]),
    );
    expect([ana, dan, ion].map((u) => levels.get(u.userId))).toEqual(["manage", "delete", "read"]);
    // The folder's history says why the right changed.
    const { rows } = await db.execute(
      sql`SELECT actor_type, before, after FROM audit.audit_log
           WHERE entity_id = ${top} AND action = 'files.right.set' AND actor_type = 'system'`,
    );
    expect(rows).toEqual([
      {
        actor_type: "system",
        before: { userId: dan.userId, level: "write" },
        after: { userId: dan.userId, level: "delete" },
      },
    ]);
  });

  it("audits an upload to Files without the file's name", async () => {
    for (const policy of [PRIVATE_FILES, SHARED_FILES]) {
      const { fileId } = await beginUpload(
        db,
        ana,
        storage,
        { originalName: "Diagnosis Rusu.pdf", sizeBytes: 10, sha256: "d".repeat(64) },
        policy,
      );
      const rows = await audit(fileId);
      expect(rows.map((r) => r.action)).toEqual(["documents.file.upload"]);
      expect(JSON.stringify(rows)).not.toContain("Rusu");
    }
  });

  it("lets files.manage change the rights of any shared folder (Max: the Global Admin edits any)", async () => {
    const { id: top } = await createFolder(db, ion, { space: "shared", name: "Accounting" });
    expect(
      (await listFolder(db, admin, { space: "shared" })).folders.find((f) => f.id === top)?.level,
    ).toBe("manage");
    await setRight(db, admin, { folderId: top, userId: dan.userId, level: "read" });
    expect((await listFolder(db, dan, { space: "shared", folderId: top })).level).toBe("read");
    const rows = await audit(top);
    expect(rows.map((r) => r.action)).toEqual(["files.folder.create", "files.right.set"]);
  });

  it("moves a folder with everything in it to the bin, and refuses duplicates", async () => {
    const { id: top } = await createFolder(db, ana, { space: "private", name: "Old" });
    const { id: inner } = await createFolder(db, ana, {
      space: "private",
      parentId: top,
      name: "Inner",
    });
    const fileId = await upload(ana);
    const { ids } = await addFiles(db, ana, {
      space: "private",
      folderId: inner,
      fileIds: [fileId],
    });
    await expect(
      addFiles(db, ana, { space: "private", folderId: top, fileIds: [fileId] }),
    ).rejects.toThrow(Conflict);
    await expect(createFolder(db, ana, { space: "private", name: "old" })).rejects.toThrow(
      Conflict,
    );

    await deleteFolder(db, ana, { space: "private", folderId: top });
    await expect(listFolder(db, ana, { space: "private", folderId: inner })).rejects.toThrow(
      NotFound,
    );
    await expect(entryDownload(db, ana, storage, { entryId: ids[0]! })).rejects.toThrow(NotFound);
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM files.entry WHERE id = ${ids[0]!} AND deleted_at IS NOT NULL`,
    );
    expect(rows[0]!.n).toBe(1);
    // The name is free again once the folder is in the bin.
    await createFolder(db, ana, { space: "private", name: "Old" });
  });

  it("only adds files this user uploaded for Files, and shows a checking file without a name", async () => {
    const other = await upload(ion);
    await expect(addFiles(db, ana, { space: "private", fileIds: [other] })).rejects.toThrow(
      NotFound,
    );
    const pending = await upload(ana, "scan.pdf", "pending");
    await addFiles(db, ana, { space: "private", fileIds: [pending] });
    const top = await listFolder(db, ana, { space: "private" });
    expect(top.entries.find((e) => e.fileId === pending)?.file).toBeNull();
  });

  it("keeps a manager on every shared folder and grants only to Shared Files users", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Tenders" });
    await expect(removeRight(db, ana, { folderId: top, userId: ana.userId })).rejects.toThrow(
      Conflict,
    );
    await expect(
      setRight(db, ana, { folderId: top, userId: ana.userId, level: "write" }),
    ).rejects.toThrow(Conflict);
    const tech = await createUser(db, { role: "technician" });
    await expect(setRight(db, ana, { folderId: top, userId: tech, level: "read" })).rejects.toThrow(
      Conflict,
    );
    // With a second manager the first may step down; files.manage may leave none.
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "manage" });
    await setRight(db, ana, { folderId: top, userId: ana.userId, level: "read" });
    await removeRight(db, admin, { folderId: top, userId: ion.userId });
    expect(await listRights(db, admin, { folderId: top })).toEqual([
      { userId: ana.userId, level: "read" },
    ]);
  });

  it("adds a file once even when two adds race, and refuses spoofing names", async () => {
    const fileId = await upload(ana);
    const results = await Promise.allSettled([
      addFiles(db, ana, { space: "private", fileIds: [fileId] }),
      addFiles(db, ana, { space: "private", fileIds: [fileId] }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected");
    expect(failed?.status === "rejected" && failed.reason).toBeInstanceOf(Conflict);
    for (const name of ["..", "a\u202Efdp.exe", "x/y"]) {
      await expect(createFolder(db, ana, { space: "private", name })).rejects.toThrow();
    }
  });

  it("names shared top folders per creator, so a taken name reveals nothing", async () => {
    await createFolder(db, ana, { space: "shared", name: "Hidden plans" });
    await createFolder(db, dan, { space: "shared", name: "hidden plans" });
    await expect(createFolder(db, dan, { space: "shared", name: "Hidden Plans" })).rejects.toThrow(
      Conflict,
    );
  });

  it("refuses a shared top folder that is not its own root", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Root check" });
    await expect(
      db.execute(sql`INSERT INTO files.folder (id, space, root_id, name, created_by)
        VALUES (${newId()}, 'shared', ${top}, 'x', ${ana.userId})`),
    ).rejects.toMatchObject({ cause: { constraint: "folder_top_root_ck" } });
  });

  it("gives nothing to a user without Files permissions", async () => {
    const outsider = actor(await createUser(db, { role: "technician" }), []);
    await expect(listFolder(db, outsider, { space: "private" })).rejects.toThrow(Forbidden);
    // files.manage alone sees the shared top but can't create there.
    const manager = actor(admin.userId, ["files.manage"]);
    await expect(createFolder(db, manager, { space: "shared", name: "Z" })).rejects.toThrow(
      Forbidden,
    );
  });

  it("lets the Global Admin read My Files of others, change nothing, and audits downloads (ADR-111)", async () => {
    const owner = actor(await createUser(db, { role: "accounting" }), STAFF);
    const { id: folderId } = await createFolder(db, owner, { space: "private", name: "Mine" });
    const { ids } = await addFiles(db, owner, {
      space: "private",
      folderId,
      fileIds: [await upload(owner, "Payslip Rusu.pdf")],
    });
    const { ids: topIds } = await addFiles(db, owner, {
      space: "private",
      fileIds: [await upload(owner), await upload(owner)],
    });

    const owners = await listPrivateOwners(db, globalAdmin);
    expect(owners.map((o) => o.id)).toContain(owner.userId);
    expect(owners.map((o) => o.id)).not.toContain(globalAdmin.userId);

    const top = await listFolder(db, globalAdmin, { space: "private", ownerId: owner.userId });
    expect([top.level, top.owner?.id, top.folders.map((f) => f.name)]).toEqual([
      "read",
      owner.userId,
      ["Mine"],
    ]);
    const inside = await listFolder(db, globalAdmin, { space: "private", folderId });
    expect([inside.level, inside.owner?.id]).toEqual(["read", owner.userId]);
    // Their own My Files stay the default, and are nobody else's.
    expect((await listFolder(db, globalAdmin, { space: "private" })).owner).toBeNull();
    expect((await listFolder(db, owner, { space: "private", folderId })).owner).toBeNull();

    // Every download leaves a row: who, whose, which entry; no file name.
    for (const entryId of [ids[0]!, topIds[0]!]) {
      await entryDownload(db, globalAdmin, storage, { entryId });
      const rows = await audit(entryId);
      const last = rows.at(-1)!;
      expect(last).toEqual({
        action: "files.private.download",
        after: { ownerId: owner.userId },
      });
      expect(JSON.stringify(rows)).not.toContain("Rusu");
    }
    await entryDownload(db, owner, storage, { entryId: topIds[1]! });
    expect((await audit(topIds[1]!)).map((r) => r.action)).toEqual(["files.entry.add"]);

    // Reading only.
    await expect(deleteEntry(db, globalAdmin, { entryId: ids[0]! })).rejects.toThrow(Forbidden);
    await expect(deleteFolder(db, globalAdmin, { space: "private", folderId })).rejects.toThrow(
      Forbidden,
    );
    await expect(
      renameFolder(db, globalAdmin, { space: "private", folderId, name: "x" }),
    ).rejects.toThrow(Forbidden);
    await expect(
      createFolder(db, globalAdmin, { space: "private", parentId: folderId, name: "x" }),
    ).rejects.toThrow(Forbidden);
    const own = await upload(globalAdmin);
    await expect(
      addFiles(db, globalAdmin, { space: "private", folderId, fileIds: [own] }),
    ).rejects.toThrow(Forbidden);

    // What the owner deleted is gone for the Global Admin, the owner's place in the list too.
    await deleteFolder(db, owner, { space: "private", folderId });
    for (const id of topIds) await deleteEntry(db, owner, { entryId: id });
    await expect(entryDownload(db, globalAdmin, storage, { entryId: ids[0]! })).rejects.toThrow(
      NotFound,
    );
    await expect(listFolder(db, globalAdmin, { space: "private", folderId })).rejects.toThrow(
      NotFound,
    );
    expect((await listPrivateOwners(db, globalAdmin)).map((o) => o.id)).not.toContain(owner.userId);

    // The Administrator and colleagues get no way in.
    for (const who of [admin, ion]) {
      await expect(listPrivateOwners(db, who)).rejects.toThrow(Forbidden);
      await expect(
        listFolder(db, who, { space: "private", ownerId: owner.userId }),
      ).rejects.toThrow(NotFound);
      await expect(
        listSubfolders(db, who, { space: "private", ownerId: owner.userId }),
      ).rejects.toThrow(NotFound);
    }
  });

  it("lists one level of the folder tree, within the viewer's rights", async () => {
    const { id: top } = await createFolder(db, ana, { space: "shared", name: "Tree top" });
    const { id: a } = await createFolder(db, ana, { space: "shared", parentId: top, name: "a" });
    await createFolder(db, ana, { space: "shared", parentId: top, name: "B" });
    const { id: gone } = await createFolder(db, ana, { space: "shared", parentId: a, name: "x" });
    const level = (who: UserActor, folderId: string | null) =>
      listSubfolders(db, who, { space: "shared", folderId });

    expect((await level(ana, null)).find((f) => f.id === top)).toEqual({
      id: top,
      name: "Tree top",
      hasFolders: true,
    });
    expect((await level(ana, top)).map((f) => [f.name, f.hasFolders])).toEqual([
      ["a", true],
      ["B", false],
    ]);
    await deleteFolder(db, ana, { space: "shared", folderId: gone });
    expect((await level(ana, top))[0]?.hasFolders).toBe(false);
    expect((await level(ion, null)).map((f) => f.id)).not.toContain(top);
    await expect(level(ion, top)).rejects.toThrow(NotFound);
  });

  it("searches names in the places a person may open, and nowhere else", async () => {
    const seeker = actor(await createUser(db, { role: "accounting" }), STAFF);
    const { id: open } = await createFolder(db, ana, { space: "shared", name: "Zebra open" });
    const { id: closed } = await createFolder(db, ana, { space: "shared", name: "Zebra closed" });
    await setRight(db, ana, { folderId: open, userId: seeker.userId, level: "read" });
    const add = async (who: UserActor, name: string, folderId: string | null) =>
      (
        await addFiles(db, who, {
          space: folderId ? "shared" : "private",
          folderId,
          fileIds: [await upload(who, name)],
        })
      ).ids[0]!;
    const visible = await add(ana, "zebra 100%.pdf", open);
    await add(ana, "zebra secret.pdf", closed);
    await add(ana, "zebra private.pdf", null);
    const mine = await add(seeker, "My ZEBRA.pdf", null);
    const binned = await add(seeker, "zebra old.pdf", null);
    await deleteEntry(db, seeker, { entryId: binned });

    const found = await searchFiles(db, seeker, { query: " zebra " });
    expect(found.folders.map((f) => f.name)).toEqual(["Zebra open"]);
    expect(found.entries.map((e) => e.id).sort()).toEqual([visible, mine].sort());
    expect(found.entries.find((e) => e.id === visible)?.place).toEqual({
      space: "shared",
      folder: { id: open, name: "Zebra open" },
    });
    expect(found.entries.find((e) => e.id === mine)?.place).toEqual({
      space: "private",
      folder: null,
    });
    expect(found.more).toBe(false);
    // % is a character here, not a wildcard.
    expect((await searchFiles(db, seeker, { query: "100%" })).entries.map((e) => e.id)).toEqual([
      visible,
    ]);
    expect((await searchFiles(db, seeker, { query: "z%a" })).entries).toEqual([]);
    // The Global Admin's search covers Shared Files, not other people's My Files.
    const all = await searchFiles(db, globalAdmin, { query: "zebra" });
    expect(all.entries.map((e) => e.file.name).sort()).toEqual([
      "zebra 100%.pdf",
      "zebra secret.pdf",
    ]);
  });

  it("lists and searches a folder with more than 500 files", async () => {
    const hoarder = actor(await createUser(db, { role: "accounting" }), STAFF);
    await db.execute(sql`
      WITH f AS (
        INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
        SELECT gen_random_uuid(), 'files', 'bulk/' || n, 'bulk ' || n || '.pdf', 'application/pdf', 10, ${"c".repeat(64)}, 'files', ${hoarder.userId}, 'verified', 'clean'
          FROM generate_series(1, 620) n RETURNING id)
      INSERT INTO files.entry (id, space, owner_id, file_id, created_by)
      SELECT gen_random_uuid(), 'private', ${hoarder.userId}, id, ${hoarder.userId} FROM f`);
    const all = await listFolder(db, hoarder, { space: "private" });
    expect(all.entries.filter((e) => e.file)).toHaveLength(620);
    const one = await searchFiles(db, hoarder, { query: "bulk 619" });
    expect(one.entries.map((e) => e.file.name)).toEqual(["bulk 619.pdf"]);
    const many = await searchFiles(db, hoarder, { query: "bulk" });
    expect([many.entries.length, many.more]).toEqual([100, true]);
  });
});
