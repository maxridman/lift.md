import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import {
  commentSuggestion,
  countSuggestions,
  getSuggestion,
  listSuggestions,
  notifySuggestionManagers,
  setSuggestionStatus,
  submitSuggestion,
  supportSuggestion,
} from "../../src/modules/suggestions";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Improvement requests (ADR-100 part C): any staff member sends one with
 * files, colleagues support it, the author and the Global Admin talk, only
 * the Global Admin moves its status; every step is audited and heard.
 */
describeWithDb("improvement requests", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let tech: UserActor;
  let accountant: UserActor;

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
  const bell = async (userId: string) =>
    (
      await db.execute<{ template: string }>(
        sql`SELECT template FROM notifications.notification WHERE user_id = ${userId} ORDER BY created_at, id`,
      )
    ).rows.map((r) => r.template);
  const lastEvent = async (requestId: string) =>
    (
      await db.execute<{ event_id: string; payload: unknown }>(
        sql`SELECT event_id, payload FROM platform.outbox WHERE aggregate_id = ${requestId} ORDER BY occurred_at DESC, event_id DESC LIMIT 1`,
      )
    ).rows[0]!;
  async function upload(by: UserActor, ownerModule = "suggestions") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${ownerModule}/${id}`}, 'screen.png', 'image/png', 10, ${"c".repeat(64)}, ${ownerModule}, ${by.userId}, 'verified', 'clean')`);
    return id;
  }
  const worker = () =>
    systemActor("worker:suggestions.notify-managers", ["suggestions.manage"], {
      requestId: newId(),
    });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    tech = actor(await createUser(db, { role: "technician" }), "technician", [
      "suggestions.submit",
    ]);
    accountant = actor(await createUser(db, { role: "accounting" }), "accounting", [
      "suggestions.submit",
    ]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("sends a request with the window and files, numbered, audited, and the Global Admin hears", async () => {
    const file = await upload(tech);
    const sent = await submitSuggestion(db, tech, {
      kind: "change",
      title: "  Show the client phone  ",
      pagePath: "/servicing/board",
      pageLabel: "Elevator Board",
      currentText: "I open the client card",
      proposalText: "Show the phone on the row",
      urgency: "high",
      fileIds: [file],
    });
    expect(sent.number).toBeGreaterThan(0);
    const detail = await getSuggestion(db, accountant, { id: sent.id });
    expect(detail.request).toMatchObject({
      title: "Show the client phone",
      status: "new",
      authorRole: "technician",
      pagePath: "/servicing/board",
      votes: 0,
    });
    expect(detail.files.map((f) => f.id)).toEqual([file]);
    expect(await audits(sent.id)).toEqual(["suggestions.request.submit"]);

    const event = await lastEvent(sent.id);
    expect(
      await notifySuggestionManagers(db, worker(), {
        eventId: event.event_id,
        payload: event.payload,
      }),
    ).toBe("notified");
    expect(
      await notifySuggestionManagers(db, worker(), {
        eventId: event.event_id,
        payload: event.payload,
      }),
    ).toBe("duplicate");
    expect(await bell(admin.userId)).toEqual(["suggestions.request.new"]);
    expect(await bell(tech.userId)).toEqual([]);

    // A file goes on one request only, and only the uploader's own.
    await expect(
      submitSuggestion(db, tech, {
        kind: "feature",
        title: "Again",
        proposalText: "x",
        fileIds: [file],
      }),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      submitSuggestion(db, accountant, {
        kind: "feature",
        title: "Theirs",
        proposalText: "x",
        fileIds: [await upload(tech)],
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("lets colleagues support a request once, but not its author", async () => {
    const { id } = await submitSuggestion(db, accountant, {
      kind: "feature",
      title: "Export to 1C",
      proposalText: "A button",
    });
    expect(await supportSuggestion(db, tech, { id, support: true })).toEqual({ changed: true });
    expect(await supportSuggestion(db, tech, { id, support: true })).toEqual({ changed: false });
    await expect(supportSuggestion(db, accountant, { id, support: true })).rejects.toBeInstanceOf(
      Conflict,
    );
    const [row] = (await listSuggestions(db, tech, { q: "1C" })).filter((r) => r.id === id);
    expect(row).toMatchObject({ votes: 1, voted: true });
    expect(await supportSuggestion(db, tech, { id, support: false })).toEqual({ changed: true });
    expect((await getSuggestion(db, tech, { id })).request.votes).toBe(0);
    expect(await audits(id)).toEqual([
      "suggestions.request.submit",
      "suggestions.request.support",
      "suggestions.request.unsupport",
    ]);
    expect((await listSuggestions(db, accountant, { side: "mine" })).map((r) => r.id)).toContain(
      id,
    );
    expect((await listSuggestions(db, tech, { side: "mine" })).map((r) => r.id)).not.toContain(id);
  });

  it("keeps comments between the author and the Global Admin, each side hearing the other", async () => {
    const { id } = await submitSuggestion(db, tech, {
      kind: "feature",
      title: "Night mode for photos",
      proposalText: "Brighter",
    });
    await expect(commentSuggestion(db, accountant, { id, body: "me too" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await commentSuggestion(db, admin, { id, body: "Which photos?" });
    expect(await bell(tech.userId)).toContain("suggestions.request.comment");
    await commentSuggestion(db, tech, { id, body: "Lift shaft photos" });
    const event = await lastEvent(id);
    expect(event.payload).toMatchObject({ kind: "reply", by: tech.userId });
    await notifySuggestionManagers(db, worker(), {
      eventId: event.event_id,
      payload: event.payload,
    });
    expect(await bell(admin.userId)).toContain("suggestions.request.reply");
    expect((await getSuggestion(db, accountant, { id })).comments.map((c) => c.body)).toEqual([
      "Which photos?",
      "Lift shaft photos",
    ]);
  });

  it("moves a request through its statuses: only the Global Admin, with reasons, never from a stale form", async () => {
    const { id, number } = await submitSuggestion(db, tech, {
      kind: "change",
      title: "Bigger buttons",
      proposalText: "On the phone",
    });
    const other = await submitSuggestion(db, accountant, {
      kind: "change",
      title: "Large buttons",
      proposalText: "Phone",
    });
    await expect(
      setSuggestionStatus(db, tech, { id, version: 1, status: "review" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await setSuggestionStatus(db, admin, {
      id,
      version: 1,
      status: "planned",
      plannedVersion: "Next",
    });
    expect(await bell(tech.userId)).toContain("suggestions.request.status");
    await expect(
      setSuggestionStatus(db, admin, { id, version: 1, status: "review" }),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      setSuggestionStatus(db, admin, { id, version: 2, status: "declined" }),
    ).rejects.toBeInstanceOf(ValidationFailed);
    await setSuggestionStatus(db, admin, {
      id,
      version: 2,
      status: "in_progress",
      plannedVersion: "Next",
    });
    await setSuggestionStatus(db, admin, {
      id,
      version: 3,
      status: "done",
      plannedVersion: "Next",
    });
    expect((await getSuggestion(db, tech, { id })).request).toMatchObject({
      status: "done",
      plannedVersion: "Next",
    });

    await expect(
      setSuggestionStatus(db, admin, {
        id: other.id,
        version: 1,
        status: "duplicate",
        duplicateOfNumber: other.number,
      }),
    ).rejects.toBeInstanceOf(ValidationFailed);
    await setSuggestionStatus(db, admin, {
      id: other.id,
      version: 1,
      status: "duplicate",
      duplicateOfNumber: number,
    });
    expect((await getSuggestion(db, tech, { id: other.id })).request.duplicateOf).toBe(id);
    expect(await audits(id)).toEqual([
      "suggestions.request.submit",
      "suggestions.request.status",
      "suggestions.request.status",
      "suggestions.request.status",
    ]);
    // A duplicate of a duplicate points at the original, so this would be a loop.
    await expect(
      setSuggestionStatus(db, admin, {
        id,
        version: 4,
        status: "duplicate",
        duplicateOfNumber: other.number,
      }),
    ).rejects.toBeInstanceOf(ValidationFailed);
    // A done request can still get its version corrected.
    await setSuggestionStatus(db, admin, {
      id,
      version: 4,
      status: "done",
      plannedVersion: "Later",
    });
    expect((await getSuggestion(db, tech, { id })).request.plannedVersion).toBe("Later");
    const counts = await countSuggestions(db, admin);
    expect(counts.done).toBeGreaterThanOrEqual(1);
    expect(counts.duplicate).toBeGreaterThanOrEqual(1);
    await expect(countSuggestions(db, tech)).rejects.toBeInstanceOf(Forbidden);
    expect((await listSuggestions(db, tech, { status: "open" })).map((r) => r.id)).not.toContain(
      id,
    );
  });

  it("is refused without suggestions.submit, and the database keeps the rules", async () => {
    const none = actor(tech.userId, "technician", []);
    await expect(listSuggestions(db, none)).rejects.toBeInstanceOf(Forbidden);
    await expect(
      submitSuggestion(db, none, { kind: "feature", title: "Nope", proposalText: "x" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      db.execute(
        sql`UPDATE suggestions.request SET status = 'declined' WHERE decline_reason IS NULL`,
      ),
    ).rejects.toMatchObject({ cause: { constraint: "request_declined_ck" } });
  });
});
