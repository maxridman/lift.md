import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { archiveHelpNote, listHelpNotes, saveHelpNote } from "../../src/modules/help";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Company notes on help articles (ADR-100 step 6): Global Admin and Admin
 * write them, every reader of the article sees them, a reader who may not
 * open the article's window sees nothing, and every change is audited.
 */
describeWithDb("help company notes", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let tech: UserActor;
  let outsider: UserActor;

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const audits = async (entityId: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${entityId} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);
  async function upload(by: UserActor, owner = "help") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${owner}/${id}`}, 'rule.jpg', 'image/jpeg', 10, ${"e".repeat(64)}, ${owner}, ${by.userId}, 'verified', 'clean')`);
    return id;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "admin" }), "admin", [
      "help.read",
      "help.notes.manage",
      "servicing.read",
    ]);
    tech = actor(await createUser(db, { role: "technician" }), "technician", [
      "help.read",
      "servicing.read",
    ]);
    outsider = actor(await createUser(db, { role: "sales" }), "sales", ["help.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("shows an admin's note with its picture to every reader of the article", async () => {
    const image = await upload(admin);
    const { id } = await saveHelpNote(db, admin, {
      articleId: "elevator-board",
      bodyRo: "  Sunați șeful de serviciu înainte de 10:00. ",
      bodyRu: "Звоните начальнику до 10:00.",
      imageFileIds: [image],
    });

    const ru = await listHelpNotes(db, tech, { articleId: "elevator-board", locale: "ru" });
    expect(ru.canManage).toBe(false);
    expect(ru.notes).toHaveLength(1);
    expect(ru.notes[0]).toMatchObject({ id, text: "Звоните начальнику до 10:00.", body: null });
    expect(ru.notes[0]?.image?.id).toBe(image);
    // English is missing, so the reader gets Romanian.
    const en = await listHelpNotes(db, tech, { articleId: "elevator-board", locale: "en" });
    expect(en.notes[0]?.text).toBe("Sunați șeful de serviciu înainte de 10:00.");

    const own = await listHelpNotes(db, admin, { articleId: "elevator-board", locale: "ro" });
    expect(own.canManage).toBe(true);
    expect(own.notes[0]?.body).toEqual({
      ro: "Sunați șeful de serviciu înainte de 10:00.",
      ru: "Звоните начальнику до 10:00.",
    });
    expect(await audits(id)).toEqual(["help.note.create"]);
  });

  it("hides notes from a reader who may not open the article's window", async () => {
    await expect(
      listHelpNotes(db, outsider, { articleId: "elevator-board", locale: "ro" }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses notes from anyone without help.notes.manage, and unknown articles", async () => {
    await expect(
      saveHelpNote(db, tech, { articleId: "elevator-board", bodyRo: "Nu" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      saveHelpNote(db, admin, { articleId: "no-such-article", bodyRo: "Nu" }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses a picture that belongs to another module", async () => {
    const foreign = await upload(admin, "news");
    await expect(
      saveHelpNote(db, admin, { articleId: "stops", bodyRo: "Poza", imageFileIds: [foreign] }),
    ).rejects.toThrow();
  });

  it("edits with the version check and archives once, audited", async () => {
    const { id } = await saveHelpNote(db, admin, { articleId: "parts", bodyEn: "Ask first." });
    await saveHelpNote(db, admin, { id, version: 1, articleId: "parts", bodyEn: "Ask Ion first." });
    await expect(
      saveHelpNote(db, admin, { id, version: 1, articleId: "parts", bodyEn: "Old" }),
    ).rejects.toBeInstanceOf(Conflict);
    const before = await listHelpNotes(db, admin, { articleId: "parts", locale: "en" });
    expect(before.notes.map((n) => n.text)).toEqual(["Ask Ion first."]);

    await expect(archiveHelpNote(db, tech, { id, version: 2 })).rejects.toBeInstanceOf(Forbidden);
    await archiveHelpNote(db, admin, { id, version: 2 });
    await expect(archiveHelpNote(db, admin, { id, version: 3 })).rejects.toBeInstanceOf(Conflict);
    const after = await listHelpNotes(db, admin, { articleId: "parts", locale: "en" });
    expect(after.notes).toEqual([]);
    expect(await audits(id)).toEqual(["help.note.create", "help.note.update", "help.note.archive"]);
  });
});
