"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import {
  archiveHelpNote,
  archiveNoteSchema,
  getHelpForPage,
  listHelpNotes,
  saveHelpNote,
  saveNoteSchema,
} from "@/modules/help";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/*
 * The Help tab (ADR-100): the article for the page the reader is on. The path
 * comes from the client, which is safe: the service checks help.read and the
 * article's page permission, and answers null for anything else.
 */
export async function loadHelpForPageAction(raw: unknown) {
  return runAction(
    raw,
    z.object({ path: z.string().startsWith("/").max(500) }),
    async (ctx, input) => getHelpForPage(ctx, { path: input.path, locale: await getLocale() }),
    { name: "help.getHelpForPage" },
  );
}

/* Company notes under an article (ADR-100 step 6); each service authorizes again. */

/** A create never edits, and an edit always names its note, so each keeps its own guard. */
const createNoteSchema = saveNoteSchema.refine((v) => !v.id, {
  path: ["id"],
  message: "errors.invalid",
});
const editNoteSchema = saveNoteSchema.refine((v) => Boolean(v.id && v.version), {
  path: ["id"],
  message: "errors.required",
});

export async function loadHelpNotesAction(raw: unknown) {
  return runAction(
    raw,
    z.object({ articleId: z.string().max(60) }),
    async (ctx, input) =>
      listHelpNotes(getDb(), ctx, { articleId: input.articleId, locale: await getLocale() }),
    { name: "help.listNotes" },
  );
}

/** A new note (the form sends an idempotency key, so a double click makes one). */
export async function createHelpNoteAction(raw: unknown) {
  return runAction(raw, createNoteSchema, (ctx, i, tx) => saveHelpNote(tx ?? getDb(), ctx, i), {
    name: "help.createNote",
    idempotency: { scope: "help.note.create" },
  });
}

/** An edit: the note's version guards against a second click. */
export async function saveHelpNoteAction(raw: unknown) {
  return runAction(raw, editNoteSchema, (ctx, i) => saveHelpNote(getDb(), ctx, i), {
    name: "help.saveNote",
  });
}

export async function archiveHelpNoteAction(raw: unknown) {
  return runAction(
    raw,
    archiveNoteSchema,
    (ctx, i) => archiveHelpNote(getDb(), ctx, i).then(() => null),
    { name: "help.archiveNote" },
  );
}
