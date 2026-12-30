import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { describeElevators, listUpsElevators } from "@/modules/register";
import { type ActorContext, authorize, type PermissionCode, systemActor } from "@/platform/actor";
import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { ValidationFailed } from "@/platform/problem";

import { selectLiveAssignments } from "../db/assignments";
import { selectLastUpsDischarges, selectUpsReminders, upsertUpsReminders } from "../db/ups";
import { recordUpsDischargeSchema } from "../schemas";
import { shouldRemindUps, upsDueOn } from "../ups";
import { type Deps, nowOf } from "./common";
import { addServiceLogEntry } from "./log";

/**
 * The half-yearly full discharge of a lift's UPS (Max, 2026-12-30, ADR-118).
 * The register says which lifts have one; a discharge is a service log entry,
 * so it stays in the lift's history; the worker reminds of the due ones.
 */
const READ = "servicing.read" satisfies PermissionCode;
const LOG = "servicing.log.write" satisfies PermissionCode;
const HEAD = "servicing.idle.confirm" satisfies PermissionCode;

export interface UpsDischarge {
  elevatorId: string;
  /** The last recorded full discharge. */
  lastOn: string | null;
  dueOn: string;
  due: boolean;
}

async function dischargesOf(
  db: DbExecutor,
  lifts: readonly { id: string; upsSince: string }[],
  today: string,
): Promise<UpsDischarge[]> {
  const last = await selectLastUpsDischarges(
    db,
    lifts.map((l) => l.id),
  );
  return lifts.map((lift) => {
    const lastOn = last.get(lift.id) ?? null;
    // A UPS marked after the last discharge is another one: it counts from its own day.
    const dueOn = upsDueOn(lastOn && lastOn > lift.upsSince ? lastOn : lift.upsSince);
    return { elevatorId: lift.id, lastOn, dueOn, due: dueOn <= today };
  });
}

/** One lift's UPS discharge dates; null for a lift without a UPS or out of use. */
export async function getUpsDischarge(
  db: DbExecutor,
  ctx: ActorContext,
  input: { elevatorId: string },
  deps: Pick<Deps, "now"> = {},
): Promise<UpsDischarge | null> {
  authorize(ctx, READ);
  const lifts = await listUpsElevators(db, ctx, { elevatorId: input.elevatorId });
  const [found] = await dischargesOf(db, lifts, todayInChisinau(nowOf(deps)));
  return found ?? null;
}

/** Lifts whose UPS is due for a full discharge, longest overdue first. */
export async function listUpsDue(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Pick<Deps, "now"> = {},
): Promise<UpsDischarge[]> {
  authorize(ctx, READ);
  const all = await dischargesOf(db, await listUpsElevators(db, ctx), todayInChisinau(nowOf(deps)));
  return all.filter((d) => d.due).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** Records a full discharge done today or on a past day. */
export async function recordUpsDischarge(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof recordUpsDischargeSchema>,
  deps: Pick<Deps, "now"> = {},
): Promise<{ id: string }> {
  authorize(ctx, LOG);
  const data = recordUpsDischargeSchema.parse(input);
  const now = nowOf(deps);
  const today = todayInChisinau(now);
  if (data.doneOn > today) throw new ValidationFailed([{ path: "doneOn", code: "in_future" }]);
  return addServiceLogEntry(
    db,
    ctx,
    {
      elevatorId: data.elevatorId,
      kind: "ups_discharge",
      // A past day is known without its hour: noon keeps it on that day.
      occurredAt: (data.doneOn === today ? now : chisinauTimeOn(data.doneOn, 12)).toISOString(),
      body: data.note?.trim() || null,
    },
    { now: deps.now },
  );
}

/**
 * Worker job `servicing.ups-reminder` (every morning): one notice per person
 * with all the lifts due, to the lift's assigned technicians, or to the Head
 * of Servicing when nobody who writes the service log is assigned. Repeated
 * weekly until the discharge is recorded.
 */
export async function sendUpsReminders(
  db: Db,
  deps: Pick<Deps, "now"> = {},
): Promise<{ lifts: number; people: number }> {
  const now = nowOf(deps);
  const today = todayInChisinau(now);
  const ctx = systemActor("worker:servicing.ups", [READ, LOG, HEAD, "register.read"], {
    requestId: newId(now),
  });
  return db.transaction(async (tx) => {
    const due = await listUpsDue(tx, ctx, deps);
    const sent = await selectUpsReminders(
      tx,
      due.map((d) => d.elevatorId),
    );
    const dueNow = due.filter((d) => shouldRemindUps(d.dueOn, sent.get(d.elevatorId), today));
    if (dueNow.length === 0) return { lifts: 0, people: 0 };

    const field = new Set(await listPermissionHolders(tx, ctx, { permission: LOG }));
    const heads = (await listPermissionHolders(tx, ctx, { permission: HEAD })).filter((id) =>
      field.has(id),
    );
    const assigned = new Map<string, string[]>();
    for (const a of await selectLiveAssignments(tx, {})) {
      if (field.has(a.userId)) {
        assigned.set(a.elevatorId, [...(assigned.get(a.elevatorId) ?? []), a.userId]);
      }
    }
    const liftsOf = new Map<string, string[]>();
    const reminded = dueNow.filter((d) => {
      const people = assigned.get(d.elevatorId) ?? heads;
      for (const userId of people) {
        liftsOf.set(userId, [...(liftsOf.get(userId) ?? []), d.elevatorId]);
      }
      return people.length > 0;
    });
    for (const [userId, lifts] of liftsOf) {
      await notifyUsers(tx, ctx, {
        template: "servicing.ups.due",
        userIds: [userId],
        data: { count: lifts.length, ...(await onlyLift(tx, ctx, lifts)) },
      });
    }
    await upsertUpsReminders(
      tx,
      reminded.map((d) => ({ elevatorId: d.elevatorId, dueOn: d.dueOn, sentOn: today })),
    );
    await recordAudit(tx, ctx, {
      action: "servicing.ups.remind",
      entityType: "ups_reminder",
      entityId: newId(),
      after: { elevatorIds: reminded.map((d) => d.elevatorId), userIds: [...liftsOf.keys()] },
    });
    return { lifts: reminded.length, people: liftsOf.size };
  });
}

/** A notice about one lift names it and opens it. */
async function onlyLift(db: DbExecutor, ctx: ActorContext, lifts: readonly string[]) {
  if (lifts.length !== 1) return {};
  const [label] = await describeElevators(db, ctx, { ids: lifts });
  return label
    ? { elevatorId: label.id, lift: `${label.internalCode}, ${label.address}`.slice(0, 255) }
    : {};
}
