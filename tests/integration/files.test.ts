import { readFileSync } from "node:fs";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import { beginUpload } from "../../src/modules/documents";
import {
  addFiles,
  createFolder,
  deleteEntry,
  deleteFolder,
  entryDownload,
  listFolder,
  listRights,
  PRIVATE_FILES,
  removeRight,
  renameFolder,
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
 * Files (M9, ADR-070): My Files is the owner's alone (the Global Admin
 * included gets 404), shared folders follow the rights on their top folder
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
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("keeps My Files to its owner: nobody else, the Global Admin included, sees it", async () => {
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
});
