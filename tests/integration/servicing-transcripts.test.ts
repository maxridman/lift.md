import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeTranscriber } from "../../src/integrations/elevenlabs/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import {
  addServiceLogEntry,
  getElevatorHistory,
  transcribeVisitVoice,
  VISIT_TRANSCRIPTS_PER_DAY,
} from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * A visit's voice notes as text (Max, 2026-12-14, "transcribed like the
 * bot's"): whichever of "file servable" and "visit saved" comes second sends
 * the audio once to speech-to-text; the text shows in the lift's history;
 * photos and videos never reach the provider; a provider outage is retried
 * and a permanent refusal leaves the note without text.
 */
describeWithDb("servicing: visit voice notes to text", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let head: UserActor;
  let technician: UserActor;
  const storage = createFakeStorage();

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function elevator(): Promise<string> {
    const { id: clientId } = await createClient(db, head, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, head, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    return (await createElevator(db, head, { buildingId })).id;
  }

  /** A stored servicing upload; `scan` not_scanned means not servable yet. */
  async function upload(name: string, mimeType: string, scan = "clean") {
    const id = newId();
    const bytes = new TextEncoder().encode(`${name}-${id}`);
    const key = `servicing/${id}`;
    await storage.put(key, bytes, mimeType);
    const sha = createHash("sha256").update(bytes).digest("hex");
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'lift-test', ${key}, ${name}, ${mimeType}, ${bytes.byteLength}, ${sha}, 'servicing', ${technician.userId}, 'verified', ${scan})`);
    return id;
  }

  async function visit(fileIds: string[]) {
    const elevatorId = await elevator();
    const { id } = await addServiceLogEntry(db, technician, {
      elevatorId,
      kind: "maintenance_visit",
      occurredAt: "2026-12-14T08:00:00Z",
      fileIds,
    });
    return { elevatorId, entryId: id };
  }

  async function transcriptOf(fileId: string) {
    const { rows } = await db.execute<{ text: string | null; language: string | null }>(
      sql`SELECT text, language FROM servicing.file_transcript WHERE file_id = ${fileId}`,
    );
    return rows[0] ?? null;
  }

  async function attachedEvent(entryId: string) {
    const { rows } = await db.execute<{ event_id: string; payload: { fileIds: string[] } }>(sql`
      SELECT event_id, payload FROM platform.outbox
       WHERE event_type = 'servicing.log_files.attached.v1' AND aggregate_id = ${entryId}`);
    return rows;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    head = actor(await createUser(db, { role: "servicing" }), "servicing", PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), "technician", [
      "servicing.read",
      "servicing.log.write",
    ]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("transcribes a saved visit's voice note once and shows the text in the history", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice-20261214-101500.m4a", "audio/mp4");
    const photo = await upload("cabina.jpg", "image/jpeg");
    const { elevatorId, entryId } = await visit([voice, photo]);

    const [event] = await attachedEvent(entryId);
    expect(event!.payload.fileIds).toEqual([voice, photo]);

    const said = "Ușa de la etajul 3 nu se închide, am schimbat senzorul.";
    stt.answer(said, "ro", 0.97);
    const job = { eventId: event!.event_id, entryId, fileIds: [voice, photo] };
    expect(await transcribeVisitVoice(db, { storage, transcriber: stt }, job)).toEqual({
      outcomes: ["transcribed", "skipped"],
    });
    expect(stt.heard).toEqual([
      expect.objectContaining({ name: "voice-20261214-101500.m4a", mimeType: "audio/mp4" }),
    ]);
    expect(await transcriptOf(voice)).toEqual({ text: said, language: "ro" });

    // The scan's event afterwards (or a rerun) makes no second paid call.
    expect(
      await transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: newId(), fileId: voice, ownerModule: "servicing" },
      ),
    ).toEqual({ outcomes: ["done"] });
    expect(stt.heard).toHaveLength(1);

    const history = await getElevatorHistory(db, technician, { elevatorId, limit: 10 });
    const files = history.items.find((i) => i.id === entryId)!.files;
    expect(files.find((f) => f.id === voice)?.transcript).toBe(said);
    expect(files.find((f) => f.id === photo)?.transcript).toBeUndefined();

    const { rows: audit } = await db.execute<{ after: Record<string, unknown> }>(sql`
      SELECT after FROM audit.audit_log
       WHERE action = 'servicing.transcript.create' AND entity_id = ${entryId}`);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.after).toMatchObject({ fileId: voice, chars: said.length });
    expect(JSON.stringify(audit[0]!.after)).not.toContain("senzorul");
  });

  it("waits for the scan when the visit is saved first, then the scan's event does the work", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice.webm", "audio/webm", "not_scanned");
    const { entryId } = await visit([voice]);
    const [event] = await attachedEvent(entryId);
    expect(
      await transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: event!.event_id, entryId, fileIds: [voice] },
      ),
    ).toEqual({ outcomes: ["waiting"] });
    expect(stt.heard).toHaveLength(0);

    await db.execute(sql`UPDATE documents.file SET scan_status = 'clean' WHERE id = ${voice}`);
    stt.answer("Totul funcționează.");
    expect(
      await transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: newId(), fileId: voice, ownerModule: "servicing" },
      ),
    ).toEqual({ outcomes: ["transcribed"] });
    expect((await transcriptOf(voice))?.text).toBe("Totul funcționează.");
  });

  it("skips a scanned file that no visit holds yet, and another module's file", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice.m4a", "audio/mp4");
    const run = (ownerModule: string) =>
      transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: newId(), fileId: voice, ownerModule },
      );
    expect(await run("servicing")).toEqual({ outcomes: ["skipped"] });
    expect(await run("telegram")).toEqual({ outcomes: ["skipped"] });
    expect(stt.heard).toHaveLength(0);
  });

  it("gives the lease back on a provider outage, and stores no text for a permanent refusal", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice.m4a", "audio/mp4");
    const { entryId } = await visit([voice]);
    const job = { eventId: newId(), entryId, fileIds: [voice] };

    stt.fail(new Error("503"));
    await expect(transcribeVisitVoice(db, { storage, transcriber: stt }, job)).rejects.toThrow(
      "503",
    );
    expect((await transcriptOf(voice))?.text).toBeNull();

    stt.fail(Object.assign(new Error("422"), { permanent: true }));
    expect(await transcribeVisitVoice(db, { storage, transcriber: stt }, job)).toEqual({
      outcomes: ["failed"],
    });
    expect((await transcriptOf(voice))?.text).toBe("");
  });

  it("leaves a visit filed from a Telegram report alone (the bot transcribed it)", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice.m4a", "audio/mp4");
    const { entryId } = await visit([voice]);
    await db.execute(
      sql`UPDATE servicing.service_log_entry SET source = 'telegram' WHERE id = ${entryId}`,
    );
    expect(
      await transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: newId(), fileId: voice, ownerModule: "servicing" },
      ),
    ).toEqual({ outcomes: ["skipped"] });
    expect(stt.heard).toHaveLength(0);
  });

  it("does nothing without a speech-to-text key", async () => {
    const voice = await upload("voice.m4a", "audio/mp4");
    const { entryId } = await visit([voice]);
    expect(
      await transcribeVisitVoice(db, { storage }, { eventId: newId(), entryId, fileIds: [voice] }),
    ).toEqual({ outcomes: ["skipped"] });
    expect(await transcriptOf(voice)).toBeNull();
  });

  it("stops at the author's daily limit", async () => {
    const stt = createFakeTranscriber();
    const voice = await upload("voice.m4a", "audio/mp4");
    const { entryId } = await visit([voice]);
    // The limit's worth of calls already claimed today for this author's visits.
    const fillers: string[] = [];
    for (let i = 0; i < VISIT_TRANSCRIPTS_PER_DAY; i += 1) {
      fillers.push(await upload(`old-${i}.m4a`, "audio/mp4"));
    }
    const { entryId: other } = await visit(fillers.slice(0, 20));
    for (const fileId of fillers) {
      await db.execute(sql`
        INSERT INTO servicing.file_transcript (file_id, entry_id, claimed_at)
        VALUES (${fileId}, ${other}, now())`);
    }
    expect(
      await transcribeVisitVoice(
        db,
        { storage, transcriber: stt },
        { eventId: newId(), entryId, fileIds: [voice] },
      ),
    ).toEqual({ outcomes: ["over_limit"] });
    expect(stt.heard).toHaveLength(0);
  });
});
