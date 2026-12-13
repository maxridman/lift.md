/**
 * The client watch and the import report (plan step 7, ADR-062):
 * `changesForIdnos` lists status, leader and founder changes of given
 * companies in the newest applied snapshots; `listSnapshots` is the admin's
 * snapshot report (the admin page lists runs: service/runs.ts).
 */
import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import { selectChanges, selectRecentApplied, selectSnapshots } from "../db/watch";

/** The kinds the client watch reports: status (including removal), leaders, founders. */
export const WATCHED_KINDS = ["status", "removed", "leaders", "founders"] as const;
export type WatchedKind = (typeof WATCHED_KINDS)[number];

export const changesForIdnosSchema = z.object({
  idnos: z.array(z.string().regex(/^[0-9]{13}$/)).max(5000),
  /** How many of the newest applied snapshots to look at. */
  snapshots: z.number().int().min(1).max(52).default(8),
});

export interface CompanyChangeView {
  companyId: string;
  idno: string;
  companyName: string;
  /** The company's status now. */
  status: string;
  kind: WatchedKind;
  /** Raw register values: a status code, or the leader or founder text. */
  oldValue: string | null;
  newValue: string | null;
  snapshotId: string;
  snapshotDate: string | null;
}

const asText = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "object" && "status" in v) return String((v as { status: unknown }).status);
  return JSON.stringify(v);
};

/**
 * Status, leader and founder changes of the companies with these IDNOs in
 * the newest `snapshots` applied snapshots, newest first (companydir.read).
 */
export async function changesForIdnos(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof changesForIdnosSchema>,
): Promise<CompanyChangeView[]> {
  authorize(ctx, "companydir.read");
  const { idnos, snapshots } = changesForIdnosSchema.parse(input);
  const recent = await selectRecentApplied(db, snapshots);
  const dateOf = new Map(recent.map((s) => [s.id, s.snapshotDate]));
  const order = new Map(recent.map((s, i) => [s.id, i]));
  const rows = await selectChanges(db, {
    idnos: [...new Set(idnos)],
    snapshotIds: recent.map((s) => s.id),
    kinds: WATCHED_KINDS,
  });
  return rows
    .map((r) => ({
      companyId: r.companyId,
      idno: r.idno ?? "",
      companyName: r.name,
      status: r.status,
      kind: r.kind as WatchedKind,
      oldValue: asText(r.oldValue),
      newValue: asText(r.newValue),
      snapshotId: r.snapshotId,
      snapshotDate: dateOf.get(r.snapshotId) ?? null,
    }))
    .sort((a, b) => (order.get(a.snapshotId) ?? 0) - (order.get(b.snapshotId) ?? 0));
}

export interface SnapshotView {
  id: string;
  snapshotDate: string | null;
  outcome: string;
  rowsTotal: number | null;
  rowsNew: number | null;
  rowsChanged: number | null;
  rowsRemoved: number | null;
  warnings: Record<string, number>;
  rejectReason: string | null;
  manual: boolean;
  startedAt: string;
  finishedAt: string | null;
}

/** The import report: the newest runs with outcome, counts and warnings (companydir.sync). */
export async function listSnapshots(
  db: Db,
  ctx: ActorContext,
  input: { limit?: number } = {},
): Promise<SnapshotView[]> {
  authorize(ctx, "companydir.sync");
  const limit = z.number().int().min(1).max(200).default(52).parse(input.limit);
  const rows = await selectSnapshots(db, limit);
  return rows.map((s) => ({
    id: s.id,
    snapshotDate: s.snapshotDate,
    outcome: s.outcome,
    rowsTotal: s.rowsTotal,
    rowsNew: s.rowsNew,
    rowsChanged: s.rowsChanged,
    rowsRemoved: s.rowsRemoved,
    warnings: (s.warnings ?? {}) as Record<string, number>,
    rejectReason: s.rejectReason,
    manual: s.startedBy !== null,
    startedAt: s.startedAt.toISOString(),
    finishedAt: s.finishedAt?.toISOString() ?? null,
  }));
}
