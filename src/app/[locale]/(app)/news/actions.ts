"use server";

import { runAction } from "@/modules/identity";
import {
  archiveNewsPost,
  archivePostSchema,
  declineNewsPost,
  declinePostSchema,
  markNewsRead,
  markReadSchema,
  saveNewsPost,
  savePostSchema,
} from "@/modules/news";
import { getDb } from "@/platform/db";

/* Server actions for News (ADR-100 part B); each service authorizes again. */

const PAGES = {
  revalidate: [
    "/[locale]",
    "/[locale]/overview",
    "/[locale]/news",
    "/[locale]/news/[id]",
    "/[locale]/m",
  ],
} as const;

/** A create never edits, and an edit always names its post, so each keeps its own guard. */
const createPostSchema = savePostSchema.refine((v) => !v.id, {
  path: ["id"],
  message: "errors.invalid",
});
const editPostSchema = savePostSchema.refine((v) => Boolean(v.id && v.version), {
  path: ["id"],
  message: "errors.required",
});

/** A new item (the form sends an idempotency key, so a double click makes one). */
export async function createNewsPostAction(raw: unknown) {
  return runAction(raw, createPostSchema, (ctx, i, tx) => saveNewsPost(tx ?? getDb(), ctx, i), {
    ...PAGES,
    name: "news.create",
    idempotency: { scope: "news.create" },
  });
}

/** An edit, a proposal's publishing: the post's version guards against a second click. */
export async function saveNewsPostAction(raw: unknown) {
  return runAction(raw, editPostSchema, (ctx, i) => saveNewsPost(getDb(), ctx, i), {
    ...PAGES,
    name: "news.save",
  });
}

export async function declineNewsPostAction(raw: unknown) {
  return runAction(
    raw,
    declinePostSchema,
    (ctx, i) => declineNewsPost(getDb(), ctx, i).then(() => null),
    {
      ...PAGES,
      name: "news.decline",
    },
  );
}

export async function archiveNewsPostAction(raw: unknown) {
  return runAction(
    raw,
    archivePostSchema,
    (ctx, i) => archiveNewsPost(getDb(), ctx, i).then(() => null),
    {
      ...PAGES,
      name: "news.archive",
    },
  );
}

export async function markNewsReadAction(raw: unknown) {
  return runAction(raw, markReadSchema, (ctx, i) => markNewsRead(getDb(), ctx, i), {
    ...PAGES,
    name: "news.read",
  });
}
