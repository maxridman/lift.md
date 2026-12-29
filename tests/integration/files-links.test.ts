import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  addFiles,
  closeLink,
  createFolder,
  createLink,
  deleteEntry,
  deleteFolder,
  downloadFromLink,
  listLinks,
  openLink,
  removeRight,
  setRight,
  sweepLinks,
  viewLink,
} from "../../src/modules/files";
import { syncCatalog, userNames } from "../../src/modules/identity";
import { type PermissionCode, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Made up, for the test's own links. */
const WORDS = ["paper", "lift", "north", "seven"].join("-");
const WRONG = `${WORDS}-no`;

/*
 * External links (ADR-111, step 4): a visitor without an account opens one
 * file or folder with an address and a password, while its author may still
 * share it.
 */
describeWithDb("files links", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ana: UserActor;
  let ion: UserActor;
  let admin: UserActor;
  const storage = createFakeStorage();
  const STAFF: PermissionCode[] = ["files.private", "files.shared", "files.link.create"];
  const now = new Date("2027-03-20T10:00:00.000Z");
  const after = (ms: number) => new Date(now.getTime() + ms);

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "office",
    permissions: new Set(perms),
    requestId: newId(),
  });

  async function add(
    owner: UserActor,
    space: "private" | "shared",
    folderId: string | null,
    options: { name?: string; scan?: string } = {},
  ) {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`files/${id}`}, ${options.name ?? "act.pdf"}, 'application/pdf', 10, ${"c".repeat(64)}, 'files', ${owner.userId}, 'verified', ${options.scan ?? "clean"})`);
    const { ids } = await addFiles(db, owner, { space, folderId, fileIds: [id] });
    return ids[0]!;
  }
  const folder = async (
    owner: UserActor,
    space: "private" | "shared",
    name: string,
    parentId: string | null = null,
  ) => (await createFolder(db, owner, { space, name, parentId })).id;
  const share = (who: UserActor, kind: "file" | "folder", id: string, days = 7) =>
    createLink(db, who, { kind, id, recipient: "Notary", password: WORDS, days }, now);
  const attempt = (token: string, password: string, at = now, ip = "203.0.113.7") =>
    openLink(db, { token, password, ip }, at);
  async function unlocked(token: string, at = now) {
    const r = await attempt(token, WORDS, at);
    if (r.status !== "open") throw new Error(`expected open, got ${r.status}`);
    return r.cookie;
  }
  const view = (token: string, cookie?: string, folderId: string | null = null, at = now) =>
    viewLink(db, { token, cookie, folderId }, at);
  const download = (token: string, cookie: string | undefined, entryId: string, at = now) =>
    downloadFromLink(db, storage, { token, cookie, entryId }, { requireClean: false }, at);
  const notices = async (userId: string) =>
    (
      await db.execute<{ template: string }>(
        sql`SELECT template FROM notifications.notification WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows.map((r) => r.template);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 8 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "admin" }), [...STAFF, "files.manage"]);
  });
  beforeEach(async () => {
    ana = actor(await createUser(db, { role: "accounting" }), STAFF);
    ion = actor(await createUser(db, { role: "accounting" }), STAFF);
  });
  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("shows nothing before the password, then the file, and downloads it for five minutes", async () => {
    const entryId = await add(ana, "private", null, { name: "Contract Popescu.pdf" });
    const { token } = await share(ana, "file", entryId);

    expect(await view(token)).toEqual({ status: "locked" });
    expect(await download(token, undefined, entryId)).toEqual({ status: "locked" });
    const cookie = await unlocked(token);
    expect(await view(token, cookie)).toMatchObject({
      status: "open",
      files: [{ id: entryId, name: "Contract Popescu.pdf" }],
    });
    const got = await download(token, cookie, entryId);
    expect(got).toMatchObject({ status: "ok" });
    // Half an hour later the browser asks for the password again.
    expect(await view(token, cookie, null, after(30 * MINUTE))).toEqual({ status: "locked" });
  });

  it("keeps the address and the password out of the database, the audit and the outbox", async () => {
    const entryId = await add(ana, "private", null, { name: "Secret name.pdf" });
    const { id, token } = await share(ana, "file", entryId);
    const cookie = await unlocked(token);
    await download(token, cookie, entryId);
    const { rows } = await db.execute<{ all: string }>(sql`
      SELECT (SELECT coalesce(string_agg(l::text, ' '), '') FROM files.link l)
          || (SELECT coalesce(string_agg(e::text, ' '), '') FROM files.link_event e)
          || (SELECT coalesce(string_agg(a::text, ' '), '') FROM files.link_attempt a)
          || (SELECT coalesce(string_agg(a::text, ' '), '') FROM audit.audit_log a WHERE entity_type = 'files_link')
          || (SELECT coalesce(string_agg(n::text, ' '), '') FROM notifications.notification n)
          || (SELECT coalesce(string_agg(o::text, ' '), '') FROM platform.outbox o) AS all`);
    const stored = rows[0]!.all;
    expect(stored).toContain(id);
    for (const secret of [token, WORDS, "Secret name", "203.0.113.7", cookie]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("gives one answer for unknown, expired and closed links", async () => {
    const entryId = await add(ana, "private", null);
    const { token } = await share(ana, "file", entryId, 1);
    const closed = await share(ana, "file", entryId);
    const cookie = await unlocked(closed.token);
    await closeLink(db, ana, { linkId: closed.id }, now);
    const gone = { status: "gone" };
    for (const [t, at] of [
      ["x".repeat(43), now],
      ["../etc", now],
      [token, after(DAY)],
      [closed.token, now],
    ] as const) {
      expect(await view(t, cookie, null, at)).toEqual(gone);
      expect(await attempt(t, WORDS, at)).toEqual(gone);
      expect(await download(t, cookie, entryId, at)).toEqual(gone);
    }
  });

  it("stops when the target is deleted", async () => {
    const top = await folder(ana, "private", "For the notary");
    const entryId = await add(ana, "private", top);
    const file = await share(ana, "file", entryId);
    const whole = await share(ana, "folder", top);
    const [a, b] = [await unlocked(file.token), await unlocked(whole.token)];
    await deleteEntry(db, ana, { entryId }, now);
    expect(await view(file.token, a)).toEqual({ status: "gone" });
    expect(await download(whole.token, b, entryId)).toEqual({ status: "file" });
    await deleteFolder(db, ana, { space: "private", folderId: top }, now);
    expect(await view(whole.token, b)).toEqual({ status: "gone" });
  });

  it("stops when its author is deactivated", async () => {
    const entryId = await add(ana, "private", null);
    const { token } = await share(ana, "file", entryId);
    const cookie = await unlocked(token);
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${ana.userId}`,
    );
    expect(await view(token, cookie)).toEqual({ status: "gone" });
    expect(await download(token, cookie, entryId)).toEqual({ status: "gone" });
    expect(await attempt(token, WORDS)).toEqual({ status: "gone" });
  });

  it("stops when its author loses the folder, or the right to make links", async () => {
    const top = await folder(ana, "shared", `Tenders ${newId()}`);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "manage" });
    const entryId = await add(ana, "shared", top);
    const { token } = await share(ion, "folder", top);
    const cookie = await unlocked(token);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "delete" });
    expect(await view(token, cookie)).toEqual({ status: "gone" });
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "manage" });
    expect(await view(token, cookie)).toMatchObject({ status: "open" });
    await db.execute(sql`
      INSERT INTO identity.user_permission_override (user_id, permission_code, effect, created_by)
      VALUES (${ion.userId}, 'files.link.create', 'revoke', ${admin.userId})`);
    expect(await download(token, cookie, entryId)).toEqual({ status: "gone" });
    await removeRight(db, ana, { folderId: top, userId: ion.userId });
  });

  it("opens a folder and what is in it, and nothing beside it", async () => {
    const top = await folder(ana, "private", "Object");
    const inside = await folder(ana, "private", "Acts", top);
    const deep = await add(ana, "private", inside);
    const beside = await folder(ana, "private", "Salaries");
    const other = await add(ana, "private", beside);
    const loose = await add(ana, "private", null);
    const { token } = await share(ana, "folder", inside);
    const cookie = await unlocked(token);

    expect(await view(token, cookie)).toMatchObject({
      name: "Acts",
      path: [{ id: inside }],
      files: [{ id: deep }],
    });
    // The parent, a neighbour and a made-up folder all show the link's own folder.
    for (const id of [top, beside, newId()]) {
      expect(await view(token, cookie, id)).toMatchObject({ path: [{ id: inside }] });
    }
    for (const id of [other, loose, newId()]) {
      expect(await download(token, cookie, id)).toEqual({ status: "file" });
    }
    // A file added later is there: the folder is live.
    const later = await folder(ana, "private", "Later", inside);
    const added = await add(ana, "private", later);
    expect(await view(token, cookie, later)).toMatchObject({
      path: [{ id: inside }, { id: later }],
      files: [{ id: added }],
    });
    expect(await download(token, cookie, added)).toMatchObject({ status: "ok" });
  });

  it("doesn't open one link with another's cookie, nor with a changed one", async () => {
    const entryId = await add(ana, "private", null);
    const [a, b] = [await share(ana, "file", entryId), await share(ana, "file", entryId)];
    const cookie = await unlocked(a.token);
    const [until, mac] = cookie.split(".");
    for (const bad of [cookie, `${Number(until) + 1}.${mac}`, "", "1.2", `${until}.`]) {
      expect(await view(b.token, bad)).toEqual({ status: "locked" });
    }
    expect(await view(a.token, `${Number(until) + 1}.${mac}`)).toEqual({ status: "locked" });
  });

  it("makes an address wait after five wrong passwords, and only that address", async () => {
    const entryId = await add(ana, "private", null);
    const { token } = await share(ana, "file", entryId);
    for (let i = 0; i < 5; i++) expect(await attempt(token, WRONG)).toEqual({ status: "wrong" });
    expect(await attempt(token, WORDS)).toEqual({ status: "wait" });
    expect(await attempt(token, WORDS, after(15 * MINUTE - 1))).toEqual({ status: "wait" });
    expect(await attempt(token, WORDS, now, "198.51.100.2")).toMatchObject({ status: "open" });
    expect(await attempt(token, WORDS, after(15 * MINUTE))).toMatchObject({ status: "open" });
  });

  it("holds the limit when tries come at the same moment", async () => {
    const entryId = await add(ana, "private", null);
    const { token } = await share(ana, "file", entryId);
    const results = await Promise.all(Array.from({ length: 12 }, () => attempt(token, WRONG)));
    expect(results.filter((r) => r.status === "wrong")).toHaveLength(5);
    expect(results.filter((r) => r.status === "wait")).toHaveLength(7);
  });

  it("doesn't count right passwords", async () => {
    const entryId = await add(ana, "private", null);
    const { token } = await share(ana, "file", entryId);
    for (let i = 0; i < 8; i++) await unlocked(token);
    expect(await attempt(token, ` ${WORDS} `)).toMatchObject({ status: "open" });
  });

  it("closes itself after twenty wrong passwords and tells its author", async () => {
    const entryId = await add(ana, "private", null);
    const { id, token } = await share(ana, "file", entryId);
    const statuses: string[] = [];
    for (let i = 0; i < 20; i++) {
      statuses.push((await attempt(token, WRONG, now, `198.51.100.${Math.floor(i / 5)}`)).status);
    }
    expect(statuses.slice(0, 19).every((s) => s === "wrong")).toBe(true);
    expect(statuses[19]).toBe("gone");
    expect(await attempt(token, WORDS, now, "192.0.2.1")).toEqual({ status: "gone" });
    expect(await notices(ana.userId)).toEqual(["files.link.locked"]);
    const { items } = await listLinks(db, ana, now);
    expect(items).toMatchObject([{ id, state: "locked" }]);
  });

  it("closes at the limit even when the last wrong try was cut off", async () => {
    const { id, token } = await share(ana, "file", await add(ana, "private", null));
    await db.execute(sql`UPDATE files.link SET failed_attempts = 20 WHERE id = ${id}`);
    expect(await attempt(token, WORDS)).toEqual({ status: "gone" });
    expect(await notices(ana.userId)).toEqual(["files.link.locked"]);
  });

  it("refuses a file the scan hasn't passed when it has to be clean", async () => {
    const skipped = await add(ana, "private", null, { scan: "skipped" });
    const clean = await add(ana, "private", null);
    for (const [entryId, status] of [
      [skipped, "file"],
      [clean, "ok"],
    ] as const) {
      const { token } = await share(ana, "file", entryId);
      const cookie = await unlocked(token);
      const input = { token, cookie, entryId };
      expect(await downloadFromLink(db, storage, input, { requireClean: true }, now)).toMatchObject(
        { status },
      );
      expect(await download(token, cookie, entryId)).toMatchObject({ status: "ok" });
    }
  });

  it("counts downloads and tells the author of the first one only", async () => {
    const entryId = await add(ana, "private", null);
    const { id, token } = await share(ana, "file", entryId);
    const cookie = await unlocked(token);
    await Promise.all([1, 2, 3].map(() => download(token, cookie, entryId)));
    await download(token, cookie, entryId, after(MINUTE));
    expect(await notices(ana.userId)).toEqual(["files.link.downloaded"]);
    const { items } = await listLinks(db, ana, now);
    expect(items).toMatchObject([
      { id, name: "act.pdf", state: "active", downloads: 4, lastDownload: after(MINUTE) },
    ]);
  });

  it("lets only the owner, or the folder's manager, make a link", async () => {
    const mine = await add(ana, "private", null);
    const top = await folder(ana, "shared", `Drawings ${newId()}`);
    const drawing = await add(ana, "shared", top);
    await setRight(db, ana, { folderId: top, userId: ion.userId, level: "delete" });
    await expect(share(ion, "file", mine)).rejects.toBeInstanceOf(NotFound);
    await expect(share(ion, "file", drawing)).rejects.toBeInstanceOf(NotFound);
    await expect(share(ion, "folder", top)).rejects.toBeInstanceOf(NotFound);
    // Reading everyone's My Files doesn't give the right to pass them on.
    const reader = actor(admin.userId, [...STAFF, "files.manage", "files.private.read_all"]);
    await expect(share(reader, "file", mine)).rejects.toBeInstanceOf(NotFound);
    const without = actor(ana.userId, ["files.private", "files.shared"]);
    await expect(share(without, "file", mine)).rejects.toBeInstanceOf(Forbidden);
    await expect(share(admin, "folder", top)).resolves.toBeTruthy();
  });

  it("asks for a password of ten characters and a date within 90 days", async () => {
    const id = await add(ana, "private", null);
    const make = (extra: { password?: string; days?: number; recipient?: string }) =>
      createLink(db, ana, {
        kind: "file",
        id,
        recipient: "Notary",
        password: WORDS,
        days: 7,
        ...extra,
      });
    await expect(make({ password: "short" })).rejects.toThrow();
    await expect(make({ days: 91 })).rejects.toThrow();
    await expect(make({ days: 0 })).rejects.toThrow();
    await expect(make({ recipient: " " })).rejects.toThrow();
    const pending = await add(ana, "private", null, { scan: "not_scanned" });
    await expect(share(ana, "file", pending)).rejects.toBeInstanceOf(Conflict);
  });

  it("shows a person their own links, and a manager of all folders the shared ones too", async () => {
    const top = await folder(ana, "shared", `Permits ${newId()}`);
    const own = await share(ana, "file", await add(ana, "private", null));
    const shared = await share(ana, "folder", top);
    const ids = async (who: UserActor) => (await listLinks(db, who, now)).items.map((i) => i.id);
    expect((await ids(ana)).sort()).toEqual([own.id, shared.id].sort());
    expect(await ids(ion)).toEqual([]);
    const seen = await ids(admin);
    expect(seen).toContain(shared.id);
    expect(seen).not.toContain(own.id);

    await expect(closeLink(db, ion, { linkId: shared.id }, now)).rejects.toBeInstanceOf(NotFound);
    await expect(closeLink(db, admin, { linkId: own.id }, now)).rejects.toBeInstanceOf(NotFound);
    await closeLink(db, admin, { linkId: shared.id }, now);
    await closeLink(db, ana, { linkId: shared.id }, now);
    expect(await view(shared.token)).toEqual({ status: "gone" });
    expect((await listLinks(db, ana, now)).items.find((i) => i.id === shared.id)?.state).toBe(
      "closed",
    );
    // Ended links leave the list after a month.
    expect((await listLinks(db, ana, after(38 * DAY))).items).toEqual([]);
  });

  it("lists open links before ended ones, and names an author who left to a manager", async () => {
    const top = await folder(ion, "shared", `Permits ${newId()}`);
    const open = await share(ion, "folder", top);
    const closed = await createLink(
      db,
      ion,
      { kind: "folder", id: top, recipient: "Notary", password: WORDS, days: 7 },
      after(MINUTE),
    );
    await closeLink(db, ion, { linkId: closed.id }, after(2 * MINUTE));
    const { items } = await listLinks(db, ion, after(3 * MINUTE));
    expect(items.map((i) => i.id)).toEqual([open.id, closed.id]);
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${ion.userId}`,
    );
    const manager = actor(admin.userId, ["files.manage"]);
    expect((await userNames(db, manager, [ion.userId])).size).toBe(1);
    await expect(userNames(db, ana, [ion.userId])).rejects.toBeInstanceOf(Forbidden);
  });

  it("says a link stopped, without the name, once its target is gone", async () => {
    const entryId = await add(ana, "private", null);
    const { id } = await share(ana, "file", entryId);
    await deleteEntry(db, ana, { entryId }, now);
    expect((await listLinks(db, ana, now)).items).toMatchObject([
      { id, state: "stopped", name: null },
    ]);
  });

  it("forgets tries after a day, and ended links with their record after a year", async () => {
    const worker = systemActor("worker:files.bin", ["files.manage"], { requestId: newId() });
    const entryId = await add(ana, "private", null);
    const { id, token } = await share(ana, "file", entryId, 1);
    await attempt(token, WRONG);
    const cookie = await unlocked(token);
    await download(token, cookie, entryId);
    const left = async () =>
      (
        await db.execute<{ links: number; events: number; tries: number }>(sql`
          SELECT (SELECT count(*)::int FROM files.link WHERE id = ${id}) AS links,
                 (SELECT count(*)::int FROM files.link_event WHERE link_id = ${id}) AS events,
                 (SELECT count(*)::int FROM files.link_attempt WHERE link_id = ${id}) AS tries`)
      ).rows[0];
    await sweepLinks(db, worker, after(DAY));
    expect(await left()).toEqual({ links: 1, events: 2, tries: 1 });
    await sweepLinks(db, worker, after(DAY + 1));
    expect(await left()).toEqual({ links: 1, events: 2, tries: 0 });
    await sweepLinks(db, worker, after(365 * DAY + 1));
    expect(await left()).toEqual({ links: 1, events: 0, tries: 0 });
    await sweepLinks(db, worker, after(366 * DAY + 1));
    expect(await left()).toEqual({ links: 0, events: 0, tries: 0 });
  });
});
