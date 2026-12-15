import type { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { selectReportHits, selectReportMedia } from "../db/search";
import { REPORT_HITS_LIMIT, REPORT_MEDIA_LIMIT, reportSearchSchema } from "../schemas";
import { authorizeReviewer } from "./review";

/*
 * Search and the photo gallery of Maintenance and Installation Queries
 * (CRM revision 2 PR G, ADR-084): every report of the section, decided or
 * not, by its words, transcript, sender, or the lifts and projects the page
 * matched in their own modules. The section's review permission decides.
 */

const PERMISSION = {
  maintenance: "telegram.review.maintenance",
  installation: "telegram.review.installation",
} as const;

type Target =
  | { kind: "elevator"; elevatorId: string }
  | { kind: "project"; projectId: string }
  | { kind: "none" };

const targetOf = (r: {
  target_kind: string | null;
  elevator_id: string | null;
  project_id: string | null;
}): Target =>
  r.target_kind === "elevator" && r.elevator_id
    ? { kind: "elevator", elevatorId: r.elevator_id }
    : r.target_kind === "project" && r.project_id
      ? { kind: "project", projectId: r.project_id }
      : { kind: "none" };

export interface ReportHit {
  messageId: string;
  sentAt: string;
  text: string | null;
  transcript: string | null;
  senderName: string | null;
  target: Target;
  chatTitle: string | null;
  privateChat: boolean;
}

export async function searchReports(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof reportSearchSchema>,
): Promise<{ hits: ReportHit[]; full: boolean }> {
  authorizeReviewer(ctx);
  const f = reportSearchSchema.parse(input);
  authorize(ctx, PERMISSION[f.section]);
  const rows = await selectReportHits(db, { ...f, day: f.day ?? null }, REPORT_HITS_LIMIT + 1);
  return {
    full: rows.length > REPORT_HITS_LIMIT,
    hits: rows.slice(0, REPORT_HITS_LIMIT).map((r) => ({
      messageId: r.id,
      sentAt: r.sent_at,
      text: r.text,
      transcript: r.transcript,
      senderName: r.sender,
      target: targetOf(r),
      chatTitle: r.chat_title,
      privateChat: r.chat_kind === "private",
    })),
  };
}

export interface ReportMedia {
  id: string;
  kind: "photo" | "video";
  fileId: string;
  messageId: string;
  sentAt: string;
  senderName: string | null;
  target: Target;
}

export async function listReportMedia(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof reportSearchSchema>,
): Promise<{ media: ReportMedia[]; full: boolean }> {
  authorizeReviewer(ctx);
  const f = reportSearchSchema.parse(input);
  authorize(ctx, PERMISSION[f.section]);
  const rows = await selectReportMedia(db, { ...f, day: f.day ?? null }, REPORT_MEDIA_LIMIT + 1);
  return {
    full: rows.length > REPORT_MEDIA_LIMIT,
    media: rows.slice(0, REPORT_MEDIA_LIMIT).map((r) => ({
      id: r.id,
      kind: r.kind,
      fileId: r.file_id,
      messageId: r.message_id,
      sentAt: r.sent_at,
      senderName: r.sender,
      target: targetOf(r),
    })),
  };
}
