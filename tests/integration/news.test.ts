import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import {
  archiveNewsPost,
  countNewsProposals,
  declineNewsPost,
  getNewsPost,
  getRelease,
  listNews,
  listNewsPosts,
  markNewsRead,
  notifyNewsPublishers,
  type Release,
  releaseKey,
  saveNewsPost,
  whatsNew,
} from "../../src/modules/news";
import { submitSuggestion } from "../../src/modules/suggestions";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * News (ADR-100 part B): one feed of CRM versions and company posts;
 * publishers publish, everyone else proposes and hears the decision;
 * Important posts stay pinned, collect "I have read it" and reach everyone's
 * bell once; "What's new" shows a version once per person.
 */
describeWithDb("news", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let manager: UserActor;
  let tech: UserActor;

  const STAFF: PermissionCode[] = ["news.read", "news.propose", "suggestions.submit"];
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
  const lastEvent = async (postId: string) =>
    (
      await db.execute<{ event_id: string; payload: unknown }>(
        sql`SELECT event_id, payload FROM platform.outbox WHERE aggregate_id = ${postId} ORDER BY occurred_at DESC, event_id DESC LIMIT 1`,
      )
    ).rows[0]!;
  async function upload(by: UserActor) {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`news/${id}`}, 'party.jpg', 'image/jpeg', 10, ${"d".repeat(64)}, 'news', ${by.userId}, 'verified', 'clean')`);
    return id;
  }
  const worker = () =>
    systemActor("worker:news.notify-publishers", ["news.publish"], { requestId: newId() });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    manager = actor(await createUser(db, { role: "management" }), "management", [
      ...STAFF,
      "news.publish",
    ]);
    tech = actor(await createUser(db, { role: "technician" }), "technician", STAFF);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("publishes an Important post with a picture: pinned, everyone's bell, read list", async () => {
    const image = await upload(manager);
    const saved = await saveNewsPost(db, manager, {
      kind: "important",
      titleRu: "  Офис закрыт 1 января ",
      bodyRu: "Отдыхаем.",
      imageFileIds: [image],
      pinnedUntil: "2099-01-02",
      action: "publish",
    });
    expect(saved.status).toBe("published");
    expect(await bell(tech.userId)).toContain("news.important.published");
    expect(await bell(manager.userId)).not.toContain("news.important.published");

    const feed = await listNews(db, tech);
    expect(feed.entries[0]).toMatchObject({ type: "post", pinned: true });
    expect(feed.unread).toContain(`post:${saved.id}`);

    const seen = await getNewsPost(db, tech, { id: saved.id });
    expect(seen.post.title).toEqual({ ru: "Офис закрыт 1 января" });
    expect(seen.image?.id).toBe(image);
    expect(seen.readers).toBeNull();
    expect(seen.canEdit).toBe(false);

    await markNewsRead(db, tech, { keys: [`post:${saved.id}`] });
    expect(await markNewsRead(db, tech, { keys: [`post:${saved.id}`] })).toEqual({ marked: 0 });
    const own = await getNewsPost(db, manager, { id: saved.id });
    expect(own.readers?.map((r) => r.userId)).toEqual([tech.userId]);
    expect((await listNews(db, tech)).unread).not.toContain(`post:${saved.id}`);
    expect(await audits(saved.id)).toEqual(["news.post.create", "news.post.read"]);
  });

  it("lets others only propose; a publisher publishes or declines and the author hears", async () => {
    await expect(
      saveNewsPost(db, tech, {
        kind: "event",
        titleRo: "Ziua firmei",
        bodyRo: "Vineri",
        action: "publish",
      }),
    ).rejects.toBeInstanceOf(Forbidden);

    const draft = await saveNewsPost(db, tech, {
      kind: "event",
      titleRo: "Ziua firmei",
      bodyRo: "Vineri",
      action: "draft",
    });
    // A draft is its author's own.
    await expect(getNewsPost(db, manager, { id: draft.id })).rejects.toBeInstanceOf(NotFound);
    await saveNewsPost(db, tech, {
      id: draft.id,
      version: 1,
      kind: "event",
      titleRo: "Ziua firmei",
      bodyRo: "Vineri, la 17:00",
      action: "propose",
    });
    await expect(
      saveNewsPost(db, tech, {
        id: draft.id,
        version: 1,
        kind: "event",
        titleRo: "X",
        bodyRo: "Y",
        action: "propose",
      }),
    ).rejects.toBeInstanceOf(Conflict);

    const event = await lastEvent(draft.id);
    expect(
      await notifyNewsPublishers(db, worker(), { eventId: event.event_id, payload: event.payload }),
    ).toBe("notified");
    expect(
      await notifyNewsPublishers(db, worker(), { eventId: event.event_id, payload: event.payload }),
    ).toBe("duplicate");
    expect(await bell(manager.userId)).toContain("news.post.proposed");
    expect(await bell(tech.userId)).not.toContain("news.post.proposed");
    expect(await countNewsProposals(db, manager)).toBe(1);
    expect((await listNewsPosts(db, manager, { side: "proposed" })).map((p) => p.id)).toEqual([
      draft.id,
    ]);
    expect((await listNewsPosts(db, tech, { side: "mine" })).map((p) => p.id)).toContain(draft.id);
    await expect(listNewsPosts(db, tech, { side: "proposed" })).rejects.toBeInstanceOf(Forbidden);
    await expect(countNewsProposals(db, tech)).rejects.toBeInstanceOf(Forbidden);

    // Not yet published: it is not in the feed and can't be marked read.
    expect((await listNews(db, tech)).entries.some((e) => e.key === `post:${draft.id}`)).toBe(
      false,
    );
    await expect(markNewsRead(db, tech, { keys: [`post:${draft.id}`] })).rejects.toBeInstanceOf(
      NotFound,
    );

    await saveNewsPost(db, manager, {
      id: draft.id,
      version: 2,
      kind: "event",
      titleRo: "Ziua firmei",
      titleRu: "День компании",
      bodyRo: "Vineri, la 17:00",
      action: "publish",
    });
    expect(await bell(tech.userId)).toContain("news.post.decided");
    expect((await listNews(db, tech, { type: "event" })).entries.map((e) => e.key)).toContain(
      `post:${draft.id}`,
    );
    // A published post stays out of its author's hands.
    await expect(
      saveNewsPost(db, tech, {
        id: draft.id,
        version: 3,
        kind: "event",
        titleRo: "X",
        bodyRo: "Y",
        action: "propose",
      }),
    ).rejects.toBeInstanceOf(Forbidden);

    const other = await saveNewsPost(db, tech, {
      kind: "event",
      titleEn: "Party",
      bodyEn: "Friday",
      action: "propose",
    });
    await expect(
      declineNewsPost(db, tech, { id: other.id, version: 1, reason: "No" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await declineNewsPost(db, manager, { id: other.id, version: 1, reason: "Already announced" });
    await expect(
      declineNewsPost(db, manager, { id: other.id, version: 2, reason: "Again" }),
    ).rejects.toBeInstanceOf(Conflict);
    expect((await getNewsPost(db, tech, { id: other.id })).post).toMatchObject({
      status: "declined",
      declineReason: "Already announced",
    });
    expect(await audits(other.id)).toEqual(["news.post.create", "news.post.decline"]);

    await archiveNewsPost(db, manager, { id: draft.id, version: 3 });
    expect((await listNews(db, tech)).entries.some((e) => e.key === `post:${draft.id}`)).toBe(
      false,
    );
    await expect(archiveNewsPost(db, tech, { id: other.id, version: 2 })).rejects.toBeInstanceOf(
      Forbidden,
    );
    // A publisher may archive a declined post; the reason leaves with the status.
    await archiveNewsPost(db, manager, { id: other.id, version: 2 });
    expect((await getNewsPost(db, manager, { id: other.id })).post).toMatchObject({
      status: "archived",
      declineReason: null,
    });
  });

  it("shows a version's What's new once, again after new changes, with who suggested them", async () => {
    const asked = await submitSuggestion(db, tech, {
      kind: "feature",
      title: "News on the phone",
      proposalText: "Show news on the phone home",
    });
    const release = (n: number): Release => ({
      name: "next",
      date: "2026-12-20",
      items: Array.from({ length: n }, (_, i) => ({
        id: `c${i}`,
        section: "overview",
        text: { ro: "Nou", ru: "Новое", en: "New" },
        suggestions: [asked.number],
      })),
    });
    const one = { releases: [release(1)] };
    expect((await whatsNew(db, tech, {}, one))?.name).toBe("next");
    // Someone who joined on or after the version's day has nothing new.
    expect(await whatsNew(db, tech, { since: new Date("2026-12-20T08:00:00Z") }, one)).toBeNull();
    await markNewsRead(db, tech, { keys: [releaseKey(release(1))] }, one);
    expect(await whatsNew(db, tech, {}, one)).toBeNull();
    expect(await whatsNew(db, tech, {}, { releases: [release(2)] })).not.toBeNull();
    // A tab left open across a deploy may send a version key that changed: it is skipped.
    expect(await markNewsRead(db, tech, { keys: ["version:old#1"] }, one)).toEqual({ marked: 0 });

    const detail = await getRelease(db, tech, { name: "next" }, one);
    expect(detail.read).toBe(true);
    expect(detail.suggested).toEqual([
      { id: asked.id, number: asked.number, title: "News on the phone", authorId: tech.userId },
    ]);
    await expect(getRelease(db, tech, { name: "none" }, one)).rejects.toBeInstanceOf(NotFound);
  });

  it("keeps earlier versions in the feed once there are more than 50, and marks them all read", async () => {
    const releases = Array.from({ length: 120 }, (_, i): Release => ({
      name: `2026.11.1.${i + 1}`,
      date: "2026-11-01",
      items: [{ id: "one", section: "overview", text: { ro: "r", ru: "r", en: "e" } }],
    }));
    const feed = await listNews(db, tech, { type: "release" }, { releases });
    expect(feed.entries).toHaveLength(120);
    expect(feed.entries.map((e) => e.key)).toContain(releaseKey(releases[0]!));
    // "Mark all as read" sends every unread key of the page at once.
    await markNewsRead(db, manager, { keys: feed.entries.map((e) => e.key) }, { releases });
    expect((await listNews(db, manager, { type: "release" }, { releases })).unread).toEqual([]);
  });

  it("refuses readers without permissions and keeps the checks in the database", async () => {
    const nobody = actor(admin.userId, "custom", []);
    await expect(listNews(db, nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(
      saveNewsPost(db, nobody, { kind: "event", titleRo: "a", bodyRo: "b", action: "draft" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      db.execute(sql`INSERT INTO news.post (id, kind, title, body, status, author_id, updated_by)
        VALUES (${newId()}, 'event', '{}'::jsonb, '{"ro":"b"}'::jsonb, 'draft', ${admin.userId}, ${admin.userId})`),
    ).rejects.toMatchObject({ cause: { constraint: "post_title_ck" } });
    await expect(
      db.execute(sql`INSERT INTO news.post (id, kind, title, body, status, author_id, updated_by, pinned_until)
        VALUES (${newId()}, 'event', '{"ro":"a"}'::jsonb, '{"ro":"b"}'::jsonb, 'draft', ${admin.userId}, ${admin.userId}, '2099-01-01')`),
    ).rejects.toMatchObject({ cause: { constraint: "post_pinned_ck" } });
  });
});
