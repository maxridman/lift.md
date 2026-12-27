import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  addFiles,
  createFolder,
  deleteEntry,
  deleteFolder,
  listBin,
  listFolder,
  purgeBin,
  restoreEntry,
  restoreFolder,
  setRight,
} from "../../src/modules/files";
import { eraseFile, FILE_PURGED } from "../../src/modules/documents";
import { syncCatalog } from "../../src/modules/identity";
import { type PermissionCode, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const DAY = 24 * 60 * 60 * 1000;

/*
 * The bin of Files (ADR-111): what was deleted together comes back together
 * for 30 days, to its place or the nearest living folder; after that the
 * nightly purge removes the rows, and the bytes through the outbox.
 */
describeWithDb("files bin", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ana: UserActor;
  let ion: UserActor;
  let admin: UserActor;
  let globalAdmin: UserActor;
  const STAFF: PermissionCode[] = ["files.private", "files.shared"];
  const worker = () => systemActor("worker:files.bin", ["files.manage"], { requestId: newId() });
  const now = new Date("2027-03-20T10:00:00.000Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "office",
    permissions: new Set(perms),
    requestId: newId(),
  });

  async function upload(owner: UserActor, name = "act.pdf") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`files/${id}`}, ${name}, 'application/pdf', 10, ${"c".repeat(64)}, 'files', ${owner.userId}, 'verified', 'clean')`);
    return id;
  }
  async function add(owner: UserActor, space: "private" | "shared", folderId: string | null) {
    const fileId = await upload(owner);
    const { ids } = await addFiles(db, owner, { space, folderId, fileIds: [fileId] });
    return { entryId: ids[0]!, fileId };
  }
  const folder = async (
    owner: UserActor,
    space: "private" | "shared",
    name: string,
    parentId: string | null = null,
  ) => (await createFolder(db, owner, { space, name, parentId })).id;
  const names = async (who: UserActor) =>
    (await listBin(db, who, now)).items.map((i) => i.name).sort();
  const count = async (table: "folder" | "entry", id: string) =>
    (
      await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM ${sql.raw(`files.${table}`)} WHERE id = ${id}`,
      )
    ).rows[0]!.n;
  const actions = async (id: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  const purgedEvents = async (fileId: string) =>
    (
      await db.execute<{ event_id: string }>(
        sql`SELECT event_id FROM platform.outbox WHERE event_type = ${FILE_PURGED} AND aggregate_id = ${fileId}`,
      )
    ).rows;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "admin" }), [...STAFF, "files.manage"]);
    globalAdmin = actor(await createUser(db, { role: "global_admin" }), [
      ...STAFF,
      "files.manage",
      "files.private.read_all",
    ]);
  });
  // Fresh people per test, so every bin starts empty.
  beforeEach(async () => {
    ana = actor(await createUser(db, { role: "accounting" }), STAFF);
    ion = actor(await createUser(db, { role: "accounting" }), STAFF);
  });
  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("brings a folder back with what was deleted with it, not what was deleted before", async () => {
    const top = await folder(ana, "private", "Contracts");
    const sub = await folder(ana, "private", "Signed", top);
    const kept = await add(ana, "private", sub);
    const earlier = await add(ana, "private", top);
    await deleteEntry(db, ana, { entryId: earlier.entryId }, daysAgo(3));
    await deleteFolder(db, ana, { space: "private", folderId: top }, daysAgo(2));

    // The folder is one item; the file deleted before it is another; the inside isn't listed.
    const { items } = await listBin(db, ana, now);
    expect(items.map((i) => [i.kind, i.id])).toEqual([
      ["folder", top],
      ["file", earlier.entryId],
    ]);
    expect(items[0]).toMatchObject({ name: "Contracts", daysLeft: 28, needsFolder: false });
    expect(items[1]).toMatchObject({ name: "act.pdf", from: "Contracts", daysLeft: 27 });

    await restoreFolder(db, ana, { folderId: top }, now);
    const back = await listFolder(db, ana, { space: "private", folderId: top });
    expect(back.folders.map((f) => f.name)).toEqual(["Signed"]);
    expect(back.entries).toEqual([]);
    expect(
      (await listFolder(db, ana, { space: "private", folderId: sub })).entries.map((e) => e.id),
    ).toEqual([kept.entryId]);
    expect(await names(ana)).toEqual(["act.pdf"]);
    expect(await actions(top)).toEqual([
      "files.folder.create",
      "files.folder.delete",
      "files.folder.restore",
    ]);
  });

  it("keeps an item for 30 days to the minute", async () => {
    const inTime = await add(ana, "private", null);
    const late = await add(ana, "private", null);
    await deleteEntry(db, ana, { entryId: inTime.entryId }, new Date(daysAgo(30).getTime() + 1));
    await deleteEntry(db, ana, { entryId: late.entryId }, daysAgo(30));
    expect((await listBin(db, ana, now)).items.map((i) => [i.id, i.daysLeft])).toEqual([
      [inTime.entryId, 1],
    ]);
    await expect(restoreEntry(db, ana, { entryId: late.entryId }, now)).rejects.toThrow(NotFound);
    // The purge comes an hour behind.
    await purgeBin(db, worker(), { mode: "on" }, now);
    expect(await count("entry", late.entryId)).toBe(1);
    await purgeBin(db, worker(), { mode: "on" }, new Date(now.getTime() + 60 * 60 * 1000));
    expect(await count("entry", late.entryId)).toBe(0);
    await restoreEntry(db, ana, { entryId: inTime.entryId }, now);
    expect((await listFolder(db, ana, { space: "private" })).entries.map((e) => e.id)).toEqual([
      inTime.entryId,
    ]);
  });

  it("puts an item whose folder is gone into the nearest living one", async () => {
    const top = await folder(ana, "shared", "Projects");
    const mid = await folder(ana, "shared", "Botanica", top);
    const low = await folder(ana, "shared", "Photos", mid);
    const file = await add(ana, "shared", low);
    const inner = await folder(ana, "shared", "Old", low);
    await deleteEntry(db, ana, { entryId: file.entryId }, daysAgo(3));
    await deleteFolder(db, ana, { space: "shared", folderId: inner }, daysAgo(3));
    await deleteFolder(db, ana, { space: "shared", folderId: mid }, daysAgo(2));

    await restoreEntry(db, ana, { entryId: file.entryId }, now);
    await restoreFolder(db, ana, { folderId: inner }, now);
    const view = await listFolder(db, ana, { space: "shared", folderId: top });
    expect(view.entries.map((e) => e.id)).toEqual([file.entryId]);
    expect(view.folders.map((f) => f.name)).toEqual(["Old"]);
  });

  it("asks for a folder when the whole shared folder is gone, and moves the rights with it", async () => {
    const gone = await folder(ana, "shared", "Gone");
    const sub = await folder(ana, "shared", "Acts", gone);
    const deep = await folder(ana, "shared", "2026", sub);
    const file = await add(ana, "shared", gone);
    const other = await folder(ana, "shared", "Other");
    const readOnly = await folder(ion, "shared", "Ion's");
    await setRight(db, ion, { folderId: readOnly, userId: ana.userId, level: "read" });
    await deleteEntry(db, ana, { entryId: file.entryId }, daysAgo(3));
    await deleteFolder(db, ana, { space: "shared", folderId: sub }, daysAgo(3));
    await deleteFolder(db, ana, { space: "shared", folderId: gone }, daysAgo(2));

    const items = (await listBin(db, ana, now)).items;
    expect(items.map((i) => [i.id, i.needsFolder])).toEqual(
      expect.arrayContaining([
        [gone, false],
        [sub, true],
        [file.entryId, true],
      ]),
    );
    await expect(restoreEntry(db, ana, { entryId: file.entryId }, now)).rejects.toMatchObject({
      code: "restore_folder_required",
    });
    await expect(
      restoreFolder(db, ana, { folderId: sub, toFolderId: readOnly }, now),
    ).rejects.toThrow(Forbidden);
    await restoreEntry(db, ana, { entryId: file.entryId, toFolderId: other }, now);
    await restoreFolder(db, ana, { folderId: sub, toFolderId: other }, now);

    // Rights come from the new top folder, for everything inside.
    await expect(listFolder(db, ion, { space: "shared", folderId: deep })).rejects.toThrow(
      NotFound,
    );
    await setRight(db, ana, { folderId: other, userId: ion.userId, level: "read" });
    expect(
      (await listFolder(db, ion, { space: "shared", folderId: deep })).path.map((p) => p.name),
    ).toEqual(["Other", "Acts", "2026"]);
    // The old top folder's purge leaves what moved out of it.
    await purgeBin(db, worker(), { mode: "on" }, new Date(now.getTime() + 29 * DAY));
    expect(await count("folder", gone)).toBe(0);
    expect(await count("folder", deep)).toBe(1);
  });

  it("adds a number to a name taken meanwhile", async () => {
    const first = await folder(ana, "private", "Acts");
    await deleteFolder(db, ana, { space: "private", folderId: first }, daysAgo(2));
    const second = await folder(ana, "private", "acts");
    await deleteFolder(db, ana, { space: "private", folderId: second }, daysAgo(1));
    await folder(ana, "private", "ACTS");
    await restoreFolder(db, ana, { folderId: first }, now);
    await restoreFolder(db, ana, { folderId: second }, now);
    expect((await listFolder(db, ana, { space: "private" })).folders.map((f) => f.name)).toEqual([
      "ACTS",
      "Acts (2)",
      "acts (3)",
    ]);
    // A long name still fits.
    const long = "x".repeat(200);
    const a = await folder(ana, "private", long);
    await deleteFolder(db, ana, { space: "private", folderId: a }, daysAgo(1));
    await folder(ana, "private", long);
    await restoreFolder(db, ana, { folderId: a }, now);
    expect((await listFolder(db, ana, { space: "private" })).folders.map((f) => f.name)).toContain(
      `${"x".repeat(196)} (2)`,
    );
  });

  it("restores a binned file instead of adding it again", async () => {
    const file = await add(ana, "private", null);
    await deleteEntry(db, ana, { entryId: file.entryId }, daysAgo(3));
    await expect(
      addFiles(db, ana, { space: "private", fileIds: [file.fileId] }),
    ).rejects.toMatchObject({ code: "file_already_added" });
  });

  it("gives back what was deleted with a folder only together with it", async () => {
    const top = await folder(ana, "shared", "HR");
    const sub = await folder(ana, "shared", "Staff", top);
    const file = await add(ana, "shared", top);
    const before = await add(ana, "shared", top);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "delete" });
    const own = await folder(ion, "shared", "Ion's own");
    await deleteEntry(db, ana, { entryId: before.entryId }, daysAgo(2));
    await deleteFolder(db, ana, { space: "shared", folderId: top }, daysAgo(1));
    for (const who of [ion, ana]) {
      const to = who === ion ? own : null;
      await expect(restoreFolder(db, who, { folderId: sub, toFolderId: to }, now)).rejects.toThrow(
        NotFound,
      );
      await expect(
        restoreEntry(db, who, { entryId: file.entryId, toFolderId: to }, now),
      ).rejects.toThrow(NotFound);
    }
    // What was deleted before the top folder leaves it only by its manager's hand.
    expect(await names(ion)).toEqual([]);
    await expect(
      restoreEntry(db, ion, { entryId: before.entryId, toFolderId: own }, now),
    ).rejects.toThrow(Forbidden);
    expect(await names(ana)).toEqual(["HR", "act.pdf"]);
  });

  it("shows and restores only what the person may delete", async () => {
    const mine = await folder(ana, "private", "Private notes");
    await deleteFolder(db, ana, { space: "private", folderId: mine }, daysAgo(1));
    const top = await folder(ana, "shared", "Team");
    const sub = await folder(ana, "shared", "Sub", top);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "write" });
    await deleteFolder(db, ana, { space: "shared", folderId: sub }, daysAgo(2));
    expect(await names(ion)).toEqual([]);
    await expect(restoreFolder(db, ion, { folderId: sub }, now)).rejects.toThrow(Forbidden);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "delete" });
    expect(await names(ion)).toEqual(["Sub"]);
    await deleteFolder(db, ana, { space: "shared", folderId: top }, daysAgo(1));
    // The top folder needs `manage`, and so does what it left behind.
    expect(await names(ion)).toEqual([]);
    await expect(restoreFolder(db, ion, { folderId: top }, now)).rejects.toThrow(Forbidden);

    // files.manage: every shared folder, nobody's private one, the Global Admin included.
    for (const boss of [admin, globalAdmin]) {
      const seen = (await listBin(db, boss, now)).items.map((i) => i.id);
      expect(seen).toContain(top);
      expect(seen).not.toContain(mine);
      await expect(restoreFolder(db, boss, { folderId: mine }, now)).rejects.toThrow(NotFound);
    }
    await restoreFolder(db, admin, { folderId: top }, now);
    expect((await listFolder(db, ion, { space: "shared" })).folders.map((f) => f.name)).toEqual([
      "Team",
    ]);
    // Someone without the space permission has no bin of it.
    const reader = actor(ana.userId, ["files.shared"]);
    expect(await names(reader)).not.toContain("Private notes");
    await expect(listBin(db, actor(ana.userId, []), now)).rejects.toThrow(Forbidden);
  });

  it("purges after 30 days: rows, then the bytes, also when the storage fails first", async () => {
    await purgeBin(db, worker(), { mode: "on" }, now);
    const storage = createFakeStorage();
    const top = await folder(ana, "private", "Old");
    const sub = await folder(ana, "private", "Older", top);
    const file = await add(ana, "private", sub);
    await storage.put(`files/${file.fileId}`, new Uint8Array([1]), "application/pdf");
    // One file in two entries (older data): the live one keeps its bytes.
    const moved = await add(ana, "private", null);
    await deleteEntry(db, ana, { entryId: moved.entryId }, daysAgo(40));
    await db.execute(sql`
      INSERT INTO files.entry (id, space, owner_id, file_id, created_by)
      VALUES (${newId()}, 'private', ${ana.userId}, ${moved.fileId}, ${ana.userId})`);
    await deleteFolder(db, ana, { space: "private", folderId: top }, daysAgo(31));

    // Counting changes nothing.
    const counted = await purgeBin(db, worker(), { mode: "count" }, now);
    expect(counted).toMatchObject({ entries: 2, folders: 2 });
    expect(await count("folder", top)).toBe(1);

    await expect(purgeBin(db, ana, { mode: "on" }, now)).rejects.toThrow(Forbidden);
    const done = await purgeBin(db, worker(), { mode: "on" }, now);
    expect(done).toEqual({ entries: 2, folders: 2, files: 1 });
    expect(await count("folder", top)).toBe(0);
    expect(await count("folder", sub)).toBe(0);
    expect(await count("entry", file.entryId)).toBe(0);
    expect(await count("entry", moved.entryId)).toBe(0);
    expect(await purgedEvents(moved.fileId)).toEqual([]);
    expect(await actions(file.entryId)).toContain("files.entry.purge");
    expect(await actions(top)).toContain("files.folder.purge");

    // The name goes at once; the object with the event, retried until it is gone.
    const { rows } = await db.execute<{ original_name: string; deleted: boolean }>(
      sql`SELECT original_name, deleted_at IS NOT NULL AS deleted FROM documents.file WHERE id = ${file.fileId}`,
    );
    expect(rows[0]).toEqual({ original_name: "deleted", deleted: true });
    const [event] = await purgedEvents(file.fileId);
    const job = { fileId: file.fileId, eventId: event!.event_id };
    const broken = { ...storage, delete: () => Promise.reject(new Error("storage down")) };
    await expect(eraseFile(db, broken, job)).rejects.toThrow("storage down");
    expect(await eraseFile(db, storage, job)).toBe("erased");
    await expect(storage.getStream(`files/${file.fileId}`)).rejects.toThrow();
    expect(await eraseFile(db, storage, job)).toBe("duplicate");
    // An event for a file still in use erases nothing.
    expect(await eraseFile(db, storage, { fileId: moved.fileId, eventId: newId() })).toBe("in_use");
    expect(await purgeBin(db, worker(), { mode: "on" }, now)).toEqual({
      entries: 0,
      folders: 0,
      files: 0,
    });
  });

  it("lets the app's role restore and purge, and move nothing else", async () => {
    const top = await folder(ana, "private", "Role");
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE lift_app`);
        await tx.execute(sql`UPDATE files.folder SET owner_id = ${ion.userId} WHERE id = ${top}`);
      }),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE lift_app`);
      await tx.execute(
        sql`UPDATE files.folder SET parent_id = parent_id, root_id = root_id WHERE id = ${top}`,
      );
    });
  });
});
