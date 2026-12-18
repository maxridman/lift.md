import { recordAudit } from "@/modules/audit";
import {
  addServiceLogEntry,
  endIdlePeriod,
  getOpenIdlePeriod,
  recordIdlePeriod,
  type ServicingDeps,
} from "@/modules/servicing";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { DbExecutor } from "@/platform/db/transaction";
import { Conflict, DomainError } from "@/platform/problem";

import type { MessageRow } from "../db/messages";
import { updateSuggestion } from "../db/review";
import { LOGGED_NOW, type QuickAction, type StopReason, stopReasonOf } from "../engine/actions";

/**
 * A technician's own word changes the lift's status at once (Max,
 * 2026-12-14: "technician has authority to change status to Out of Service
 * without any office confirmation"). "Lift stopped" records a reported stop
 * with the technician's own permissions: the lift shows as stopped right
 * away (Stopped Now, the map, the lift page). Whether its days leave the
 * bill stays the Head of Servicing's decision in Stops To Confirm (Max: "if
 * any days out of service goes out of billing" management approves or
 * rejects). "Back in service" ends the open stop while it is still only
 * reported; a stop the Head of Servicing already confirmed is billed, so its
 * end goes to the office as before. The button suggestion is marked
 * confirmed, so it leaves Maintenance Queries.
 *
 * Answers false when servicing refuses (a closed billing month, a stop that
 * overlaps, no open stop, no permission): the suggestion stays pending and
 * the office decides, as before.
 */
export async function applyStatusNow(
  step: { tx: DbExecutor; now: Date; requestId: string; servicing?: ServicingDeps },
  /** The reporting technician, with their own permissions (`actorOnBehalfOf`). */
  actor: ActorContext,
  root: MessageRow,
  elevatorId: string,
  action: Extract<QuickAction, "stopped" | "halted" | "back">,
  suggestion: { id: string; version: number },
  detail: string | null,
  /**
   * The stop's servicing reason (Max 2026-12-14: broken, or no power / other); by
   * default read from the words (a model's stop that says "no power" is a power outage).
   */
  reason: StopReason = stopReasonOf({ reason: detail }),
): Promise<boolean> {
  // The technician: the bot acts on their behalf (`actorOnBehalfOf`).
  const userId = actor.kind === "user" ? actor.userId : actor.onBehalfOf;
  if (!step.servicing?.periodLock || !userId) return false;
  if (!can(actor, "servicing.idle.write")) return false;
  const deps: ServicingDeps = {
    ...step.servicing,
    now: () => step.now,
    source: { kind: "telegram", ref: root.id },
  };
  const today = todayInChisinau(step.now);
  try {
    await step.tx.transaction(async (sp) => {
      let appliedRef: string;
      if (action !== "back") {
        // A Telegram stop stays billed whatever its reason (bot v2, ADR-091): the Head of
        // Servicing switches Exclude from billing on when they approve the exclusion.
        const { id } = await recordIdlePeriod(
          sp,
          actor,
          { elevatorId, from: today, reason, note: detail, affectsFee: false },
          deps,
        );
        appliedRef = `servicing.idle_period:${id}`;
      } else {
        const open = await getOpenIdlePeriod(sp, actor, { elevatorId });
        // A stop the Head of Servicing confirmed is billed as confirmed: its end is theirs too.
        if (!open || open.status !== "reported") throw new Conflict("stop_not_open_reported");
        // A stop ends the day after it started at the earliest (the period's end is exclusive).
        const returnedOn = today > open.from ? today : nextDay(open.from);
        await endIdlePeriod(sp, actor, { idlePeriodId: open.id, returnedOn }, deps);
        appliedRef = `servicing.idle_period:${open.id}`;
      }
      await updateSuggestion(sp, suggestion.id, {
        status: "confirmed",
        decidedBy: userId,
        decidedAt: step.now,
        appliedRef,
        version: suggestion.version + 1,
      });
      await recordAudit(sp, actor, {
        action: "telegram.suggestion.confirm",
        entityType: "telegram_suggestion",
        entityId: suggestion.id,
        before: { status: "pending" },
        after: { status: "confirmed", appliedRef, byTechnician: true },
      });
    });
    return true;
  } catch (error) {
    if (error instanceof DomainError) return false;
    throw error;
  }
}

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Planned maintenance, a false call or a rescue (CRM revision 2 T1, Max
 * 2026-12-15: "recorded, no action") goes into the lift's service log at
 * once, written by the technician with their own `servicing.log.write`, and
 * the button suggestion is marked confirmed so it never waits in Maintenance
 * Queries. Answers false when servicing refuses: the office then decides.
 */
export async function applyLogNow(
  step: { tx: DbExecutor; now: Date; requestId: string },
  actor: ActorContext,
  root: MessageRow,
  elevatorId: string,
  action: keyof typeof LOGGED_NOW,
  suggestion: { id: string; version: number },
  words: string | null,
): Promise<boolean> {
  const userId = actor.kind === "user" ? actor.userId : actor.onBehalfOf;
  if (!userId || !can(actor, "servicing.log.write")) return false;
  try {
    await step.tx.transaction(async (sp) => {
      const { id } = await addServiceLogEntry(
        sp,
        actor,
        {
          elevatorId,
          kind: LOGGED_NOW[action],
          occurredAt: step.now.toISOString(),
          body: words?.slice(0, 2000) ?? null,
        },
        { source: { kind: "telegram", ref: root.id } },
      );
      const appliedRef = `servicing.service_log_entry:${id}`;
      await updateSuggestion(sp, suggestion.id, {
        status: "confirmed",
        decidedBy: userId,
        decidedAt: step.now,
        appliedRef,
        version: suggestion.version + 1,
      });
      await recordAudit(sp, actor, {
        action: "telegram.suggestion.confirm",
        entityType: "telegram_suggestion",
        entityId: suggestion.id,
        before: { status: "pending" },
        after: { status: "confirmed", appliedRef, byTechnician: true },
      });
    });
    return true;
  } catch (error) {
    if (error instanceof DomainError) return false;
    throw error;
  }
}

/** The servicing history entry a suggestion wrote at once, if any. */
export function loggedEntryOf(appliedRef: string | null): string | null {
  const match = /^servicing\.service_log_entry:([0-9a-f-]{36})$/.exec(appliedRef ?? "");
  return match?.[1] ?? null;
}

/**
 * A technician's note, or a closed visit's extra status, goes into the lift's
 * history at once (bot v2, ADR-091, Max 2026-12-17), written by the
 * technician with their own `servicing.log.write`. Unlike a stop, the item
 * stays pending in Maintenance Queries with the entry as its `appliedRef`:
 * the office confirms it (its photos then follow) or rejects it (the entry
 * leaves the history). Answers false when servicing refuses: the item then
 * waits for the office as before.
 */
export async function applyNoteNow(
  step: { tx: DbExecutor; now: Date; requestId: string },
  actor: ActorContext,
  root: MessageRow,
  elevatorId: string,
  suggestion: { id: string; version: number },
  entry: {
    kind: "note" | "maintenance_visit" | "repair" | "false_call";
    body: string | null;
    at: Date;
  },
): Promise<boolean> {
  if (!can(actor, "servicing.log.write")) return false;
  try {
    await step.tx.transaction(async (sp) => {
      const { id } = await addServiceLogEntry(
        sp,
        actor,
        {
          elevatorId,
          kind: entry.kind,
          occurredAt: entry.at.toISOString(),
          body: entry.body?.slice(0, 2000) ?? null,
        },
        { source: { kind: "telegram", ref: root.id } },
      );
      const appliedRef = `servicing.service_log_entry:${id}`;
      await updateSuggestion(sp, suggestion.id, { appliedRef, version: suggestion.version + 1 });
      await recordAudit(sp, actor, {
        action: "telegram.suggestion.record",
        entityType: "telegram_suggestion",
        entityId: suggestion.id,
        after: { status: "pending", appliedRef, byTechnician: true },
      });
    });
    return true;
  } catch (error) {
    if (error instanceof DomainError) return false;
    throw error;
  }
}
