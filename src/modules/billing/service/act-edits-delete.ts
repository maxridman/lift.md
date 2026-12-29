import type { ActorContext } from "@/platform/actor";
import type { Tx } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import type { ActEditInput } from "../act-edits";
import type { StoredEdit } from "../act-view";
import { type ActRow, selectActRows } from "../db/act-edits";
import { discardDrafts } from "./discard";

/**
 * Deleting a draft act as an edit (ADR-114). Unlike the others it needs no
 * computing, so an act whose contract no longer bills anything can go too.
 */
export type DeleteEdit = Extract<ActEditInput, { kind: "act_delete" }>;

/** The set's deletion; it is always the only edit in it. */
export const deletionOf = (edits: readonly ActEditInput[]): DeleteEdit | undefined =>
  edits.find((e) => e.kind === "act_delete");

async function draftRow(tx: Tx, statementId: string) {
  const [row] = await selectActRows(tx, { statementIds: [statementId] });
  if (!row?.draft) throw new Conflict("not_draft");
  return row as ActRow & { draft: NonNullable<ActRow["draft"]> };
}

/** Keeps what the draft was computed from, so another draft is never deleted in its place. */
export async function describeDeletion(
  tx: Tx,
  statementId: string,
  edit: DeleteEdit,
): Promise<StoredEdit> {
  const { draft, approved, number } = await draftRow(tx, statementId);
  const old = {
    inputsHash: draft.inputsHash,
    approvedTotalBani: approved && String(approved.totalBani),
  };
  return { edit, old, label: number ?? "", address: null };
}

/** Deletes the draft; what is left is the approved version of a correction, or nothing. */
export async function deleteAct(
  tx: Tx,
  ctx: ActorContext,
  act: { statementId: string; month: string },
  stored: { edit: DeleteEdit; old: StoredEdit["old"] },
  now: Date,
): Promise<{ netBani: bigint; totalBani: bigint }> {
  const { approved } = await draftRow(tx, act.statementId);
  const live = await describeDeletion(tx, act.statementId, stored.edit);
  if (
    live.old.inputsHash !== stored.old.inputsHash ||
    live.old.approvedTotalBani !== (stored.old.approvedTotalBani ?? null)
  ) {
    throw new Conflict("act_edit_outdated");
  }
  const { month, statementId } = act;
  const { reason } = stored.edit;
  await discardDrafts(tx, ctx, { month, statementIds: [statementId], reason }, { now: () => now });
  return approved ?? { netBani: 0n, totalBani: 0n };
}
