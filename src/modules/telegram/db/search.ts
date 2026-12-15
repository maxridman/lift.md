import { type SQL, sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

import type { Section } from "./review";

/**
 * Search over every report of a section, decided or not (CRM revision 2
 * PR G, ADR-084): message text, transcripts and the sender's name, plus the
 * lifts or projects the page found for the same words in their own modules.
 * Only this module's tables are read.
 */
export interface ReportFilter {
  section: Section;
  /** Words to look for; empty lists everything (with the day, if given). */
  q: string;
  /** Lifts and projects whose code, address, client or title matched (from register and projects). */
  elevatorIds: readonly string[];
  projectIds: readonly string[];
  /** A Chisinau day, "YYYY-MM-DD". */
  day: string | null;
}

function sectionOf(m: string, c: string, section: Section): SQL {
  const msg = sql.raw(m);
  const chat = sql.raw(c);
  return section === "maintenance"
    ? sql`(${msg}.target_kind = 'elevator' OR (coalesce(${msg}.target_kind, 'none') = 'none'
          AND (${chat}.context IS NULL OR ${chat}.context = 'maintenance')))`
    : sql`(${msg}.target_kind = 'project' OR (coalesce(${msg}.target_kind, 'none') = 'none'
          AND ${chat}.context = 'installation'))`;
}

const uuidList = (ids: readonly string[]) =>
  ids.length === 0
    ? sql`ARRAY[]::uuid[]`
    : sql`ARRAY[${sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      )}]`;

/** The matching messages as a CTE body: id, visit, burst root, sent time. */
function hits(f: ReportFilter): SQL {
  const like = `%${likeEscape(f.q)}%`;
  const words = f.q
    ? sql`AND (m.text ILIKE ${like} OR tr.text ILIKE ${like}
           OR EXISTS (SELECT 1 FROM telegram.user_link ul
                       WHERE ul.tg_user_id = m.tg_user_id AND ul.tg_name ILIKE ${like})
           OR m.elevator_id = ANY(${uuidList(f.elevatorIds)})
           OR m.project_id = ANY(${uuidList(f.projectIds)}))`
    : sql``;
  const day = f.day
    ? sql`AND (m.sent_at AT TIME ZONE 'Europe/Chisinau')::date = ${f.day}::date`
    : sql``;
  return sql`
    SELECT m.id, m.visit_id, coalesce(m.burst_root_id, m.id) AS root, m.sent_at
      FROM telegram.message m
      JOIN telegram.chat c ON c.id = m.chat_id
      LEFT JOIN telegram.transcript tr ON tr.message_id = m.id
     WHERE ${sectionOf("m", "c", f.section)} ${day} ${words}`;
}

export type ReportHitRow = {
  id: string;
  sent_at: string;
  text: string | null;
  transcript: string | null;
  sender: string | null;
  target_kind: string | null;
  elevator_id: string | null;
  project_id: string | null;
  chat_title: string | null;
  chat_kind: string;
};

/** Matching messages with words (text or transcript), newest first. */
export async function selectReportHits(
  db: DbExecutor,
  f: ReportFilter,
  limit: number,
): Promise<ReportHitRow[]> {
  const { rows } = await db.execute<ReportHitRow>(sql`
    WITH hit AS MATERIALIZED (${hits(f)})
    SELECT m.id, to_json(m.sent_at) #>> '{}' AS sent_at, m.text, tr.text AS transcript,
           (SELECT ul.tg_name FROM telegram.user_link ul WHERE ul.tg_user_id = m.tg_user_id
             ORDER BY ul.linked_at DESC LIMIT 1) AS sender,
           m.target_kind, m.elevator_id, m.project_id, c.title AS chat_title, c.kind AS chat_kind
      FROM hit
      JOIN telegram.message m ON m.id = hit.id
      JOIN telegram.chat c ON c.id = m.chat_id
      LEFT JOIN telegram.transcript tr ON tr.message_id = m.id
     WHERE coalesce(m.text, '') <> '' OR coalesce(tr.text, '') <> ''
     ORDER BY m.sent_at DESC, m.id DESC
     LIMIT ${limit}`);
  return rows;
}

export type ReportMediaRow = {
  id: string;
  kind: "photo" | "video";
  file_id: string;
  message_id: string;
  sent_at: string;
  sender: string | null;
  target_kind: string | null;
  elevator_id: string | null;
  project_id: string | null;
};

/**
 * Stored photos and videos of the matching reports, newest first: a photo
 * counts when its own message matches, or the message it was sent with (its
 * burst), or any message of the same visit.
 */
export async function selectReportMedia(
  db: DbExecutor,
  f: ReportFilter,
  limit: number,
): Promise<ReportMediaRow[]> {
  // Without words the gallery is every photo of the section (on the day):
  // no need to match through bursts and visits.
  const matches = f.q
    ? sql`AND EXISTS (SELECT 1 FROM hit h
                       WHERE h.id = mm.id
                          OR h.root = coalesce(mm.burst_root_id, mm.id)
                          OR (h.visit_id IS NOT NULL AND h.visit_id = mm.visit_id))`
    : f.day
      ? sql`AND (mm.sent_at AT TIME ZONE 'Europe/Chisinau')::date = ${f.day}::date`
      : sql``;
  const { rows } = await db.execute<ReportMediaRow>(sql`
    WITH hit AS MATERIALIZED (${hits(f)})
    SELECT md.id, md.kind, md.file_id, mm.id AS message_id,
           to_json(mm.sent_at) #>> '{}' AS sent_at,
           (SELECT ul.tg_name FROM telegram.user_link ul WHERE ul.tg_user_id = mm.tg_user_id
             ORDER BY ul.linked_at DESC LIMIT 1) AS sender,
           mm.target_kind, mm.elevator_id, mm.project_id
      FROM telegram.media md
      JOIN telegram.message mm ON mm.id = md.message_id
      JOIN telegram.chat c2 ON c2.id = mm.chat_id
     WHERE md.status = 'stored' AND md.file_id IS NOT NULL AND md.kind IN ('photo', 'video')
       AND ${sectionOf("mm", "c2", f.section)} ${matches}
     ORDER BY mm.sent_at DESC, md.id
     LIMIT ${limit}`);
  return rows;
}
