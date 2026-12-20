import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import { HELP_ARTICLES } from "../articles";
import {
  countActiveNotes,
  insertNote,
  lockArticleNotes,
  type NoteRow,
  selectActiveNotes,
  selectNote,
  updateNote,
} from "../db/notes";
import { HELP_LOCALES, type HelpLocale } from "../engine/article";
import { cleanNote, MAX_NOTES_PER_ARTICLE, type NoteText, noteText } from "../engine/notes";
import { archiveNoteSchema, listNotesSchema, saveNoteSchema } from "../schemas";
import { getHelpArticle } from "./read";

/*
 * Company notes on help articles (ADR-100 step 6). The base article is code;
 * Global Admin and Admin (help.notes.manage) add the company's own rules on
 * top, shown under the article as "Company Rules". A reader sees a note only
 * with its article, so a note never reveals a window the reader can't open.
 * Every change is audited in its transaction. Notes are archived, never deleted.
 */

const READ = "help.read" as const;
const MANAGE = "help.notes.manage" as const;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** The picture of a company note (ADR-022 uploads). */
export const HELP_NOTE_IMAGES: UploadPolicy = {
  ownerModule: "help",
  permission: MANAGE,
  allowedTypes: ["jpg", "png", "webp", "heic"],
};
const READ_IMAGES = { ownerModule: "help", permission: READ } as const;

export interface HelpNoteView {
  id: string;
  version: number;
  /** In the reader's language, else Romanian, else any written one. */
  text: string;
  /** Every written language, for the edit form (managers only). */
  body: NoteText | null;
  image: FileSummary | null;
  updatedAt: Date;
}

export interface HelpNotes {
  notes: HelpNoteView[];
  canManage: boolean;
}

const localeOf = (raw: string): HelpLocale =>
  (HELP_LOCALES as readonly string[]).includes(raw) ? (raw as HelpLocale) : "ro";

/** The article's active notes, for a reader who may open the article's window. */
export async function listHelpNotes(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listNotesSchema>,
): Promise<HelpNotes> {
  authorize(ctx, READ);
  const data = listNotesSchema.parse(input);
  const locale = localeOf(data.locale);
  const article = await getHelpArticle(ctx, { id: data.articleId, locale });
  if (!article) throw new NotFound();
  const rows = await selectActiveNotes(db, data.articleId);
  const imageIds = rows.flatMap((r) => (r.imageFileId ? [r.imageFileId] : []));
  const files = imageIds.length
    ? await describeFiles(db, ctx, { fileIds: imageIds }, READ_IMAGES)
    : [];
  const byId = new Map(files.map((f) => [f.id, f]));
  const canManage = can(ctx, MANAGE);
  return {
    canManage,
    notes: rows.map((r: NoteRow) => ({
      id: r.id,
      version: r.version,
      text: noteText(r.body, locale),
      body: canManage ? r.body : null,
      image: r.imageFileId ? (byId.get(r.imageFileId) ?? null) : null,
      updatedAt: r.updatedAt,
    })),
  };
}

/** Adds a note to an article, or changes one (`id` and `version`). */
export async function saveHelpNote(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof saveNoteSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const data = saveNoteSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  if (!HELP_ARTICLES.some((a) => a.id === data.articleId)) throw new NotFound();
  const body = cleanNote({ ro: data.bodyRo, ru: data.bodyRu, en: data.bodyEn });
  const imageFileId = data.imageFileIds[0] ?? null;
  const at = clock(deps);

  return inTransaction(db, async (tx) => {
    const before = data.id ? await selectNote(tx, data.id, { lock: true }) : null;
    if (data.id) {
      if (!before || before.articleId !== data.articleId) throw new NotFound();
      if (before.status !== "active") throw new Conflict("note_archived");
      if (before.version !== data.version) throw new Conflict("stale");
    } else {
      await lockArticleNotes(tx, data.articleId);
      if ((await countActiveNotes(tx, data.articleId)) >= MAX_NOTES_PER_ARTICLE) {
        throw new Conflict("too_many_notes");
      }
    }
    if (imageFileId && imageFileId !== before?.imageFileId) {
      await assertAttachable(tx, ctx, { fileIds: [imageFileId] }, HELP_NOTE_IMAGES);
    }
    const id = before?.id ?? newId(at);
    if (before) {
      await updateNote(tx, id, { body, imageFileId, updatedBy: by, updatedAt: at });
    } else {
      await insertNote(tx, {
        id,
        articleId: data.articleId,
        body,
        imageFileId,
        status: "active",
        authorId: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      });
    }
    await recordAudit(tx, ctx, {
      action: before ? "help.note.update" : "help.note.create",
      entityType: "help_note",
      entityId: id,
      before: before
        ? { article: before.articleId, body: before.body, image: Boolean(before.imageFileId) }
        : null,
      after: { article: data.articleId, body, image: Boolean(imageFileId) },
    });
    return { id };
  });
}

/** Takes a note off its article; it stays in the database and the audit log. */
export async function archiveHelpNote(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof archiveNoteSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = archiveNoteSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await inTransaction(db, async (tx) => {
    const row = await selectNote(tx, data.id, { lock: true });
    if (!row) throw new NotFound();
    if (row.status !== "active") throw new Conflict("note_archived");
    if (row.version !== data.version) throw new Conflict("stale");
    await updateNote(tx, row.id, { status: "archived", updatedBy: by, updatedAt: clock(deps) });
    await recordAudit(tx, ctx, {
      action: "help.note.archive",
      entityType: "help_note",
      entityId: row.id,
      before: { article: row.articleId, status: row.status },
      after: { status: "archived" },
    });
  });
}
