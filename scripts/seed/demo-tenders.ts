/**
 * Demo tenders (ADR-095): `db:seed` reads the sanitized MTender fixtures
 * (tests/fixtures/mtender, real public tenders without contact persons)
 * through the fake feed and the real daily sync, so the Tenders page has
 * suggestions, closed tenders and one of each decision. Dates are the
 * tenders' own: once their deadlines pass they show under Closed, as live
 * ones would. Runs once: when any tender exists it changes nothing.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { createFakeTenderFeed } from "../../src/integrations/mtender/fake";
import { decideTender, getTender, runTenderSync } from "../../src/modules/tenders";
import type { ActorContext } from "../../src/platform/actor";

const FIXTURES = join(import.meta.dirname, "../../tests/fixtures/mtender");

export type DemoTendersResult =
  { skipped: true } | { skipped: false; kept: number; participating: number; declined: number };

export async function seedDemoTenders(
  db: NodePgDatabase,
  actor: ActorContext,
): Promise<DemoTendersResult> {
  const existing = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM tenders.tender`,
  );
  if ((existing.rows[0]?.n ?? 0) > 0) return { skipped: true };

  const feed = createFakeTenderFeed();
  const files = readdirSync(FIXTURES)
    .filter((f) => f.endsWith(".json"))
    .sort();
  files.forEach((file, i) => {
    const json: unknown = JSON.parse(readFileSync(join(FIXTURES, file), "utf8"));
    const changedAt = new Date(Date.UTC(2026, 11, 18, 10, i)).toISOString();
    feed.put(file.replace(/\.json$/, ""), json, changedAt);
  });
  const run = await runTenderSync(db, actor, { feed, ourIdno: null });
  if (run.outcome !== "done") throw new Error(`demo tenders sync ${run.outcome}`);

  // One participating and one declined, newest first, so every tab has a row.
  const ids = (
    await db.execute<{ id: string }>(
      sql`SELECT id FROM tenders.tender ORDER BY source_changed_at DESC LIMIT 2`,
    )
  ).rows.map((r) => r.id);
  const [join_, decline] = ids;
  if (join_) {
    const t = await getTender(db, actor, { id: join_ });
    await decideTender(db, actor, {
      id: join_,
      version: t.version,
      decision: "participate",
      note: "Demo: our profile, near Chișinău.",
    });
  }
  if (decline) {
    const t = await getTender(db, actor, { id: decline });
    await decideTender(db, actor, {
      id: decline,
      version: t.version,
      decision: "declined",
      reason: "too_far",
    });
  }
  return {
    skipped: false,
    kept: run.counts.created,
    participating: join_ ? 1 : 0,
    declined: decline ? 1 : 0,
  };
}
