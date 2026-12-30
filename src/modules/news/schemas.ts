import { z } from "zod";

import { MAX_BODY, MAX_REASON, MAX_TITLE, POST_ACTIONS, POST_KINDS, READ_KEY } from "./engine/news";

/** Zod schemas for the news module's inputs (docs/API.md, ADR-100). */

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || undefined);

export const postIdSchema = z.object({ id: z.uuid() });

/**
 * A company news item from the form: title and text in at least one
 * language (the others optional), an optional picture, a pin date for
 * Important, and what to do (draft, propose, publish). `id` and `version`
 * edit an existing post.
 */
export const savePostSchema = z
  .object({
    id: z.uuid().nullish(),
    version: z.number().int().min(1).nullish(),
    kind: z.enum(POST_KINDS),
    titleRo: optText(MAX_TITLE),
    titleRu: optText(MAX_TITLE),
    titleEn: optText(MAX_TITLE),
    bodyRo: optText(MAX_BODY),
    bodyRu: optText(MAX_BODY),
    bodyEn: optText(MAX_BODY),
    imageFileIds: z.array(z.uuid()).max(1).default([]),
    pinnedUntil: z.iso.date().nullish(),
    action: z.enum(POST_ACTIONS),
  })
  .superRefine((v, ctx) => {
    if (!v.titleRo && !v.titleRu && !v.titleEn) {
      ctx.addIssue({ code: "custom", path: ["titleRo"], message: "errors.newsTitleRequired" });
    }
    if (!v.bodyRo && !v.bodyRu && !v.bodyEn) {
      ctx.addIssue({ code: "custom", path: ["bodyRo"], message: "errors.newsBodyRequired" });
    }
    if (v.id && !v.version)
      ctx.addIssue({ code: "custom", path: ["version"], message: "errors.required" });
  });

export const declinePostSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  reason: z.string().trim().min(1).max(MAX_REASON),
});

export const archivePostSchema = z.object({ id: z.uuid(), version: z.number().int().min(1) });

/** How many entries the feed shows; "Mark all as read" sends as many keys at once. */
export const NEWS_FEED_LIMIT = 200;

export const markReadSchema = z.object({
  keys: z.array(z.string().regex(READ_KEY)).min(1).max(NEWS_FEED_LIMIT),
});

export const listNewsSchema = z.object({
  /** all, CRM versions only, or one kind of company news. */
  type: z.enum(["all", "release", ...POST_KINDS]).default("all"),
  limit: z.number().int().min(1).max(NEWS_FEED_LIMIT).default(NEWS_FEED_LIMIT),
});

export const listPostsSchema = z.object({
  /** proposed: waiting for a publisher (publishers); mine: the reader's drafts and proposals. */
  side: z.enum(["proposed", "mine"]),
  limit: z.number().int().min(1).max(200).default(100),
});
