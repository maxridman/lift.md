import { createHash, randomBytes } from "node:crypto";

import { recordAudit } from "@/modules/audit";
import { actorOnBehalfOf } from "@/modules/identity";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { chisinauWall } from "@/platform/dates";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import { insertFeed, lockFeedOwner, revokeFeed, selectLiveFeed, touchFeed } from "../db/calendar";
import { plusDays } from "../engine/calendar";
import { type FeedEvent, toICalendar } from "../engine/ical";
import { type CalendarItem, listCalendar } from "./calendar";

/**
 * The private calendar link (ADR-099, Max 2026-12-29 "Private link, one
 * way"): a secret address a calendar app subscribes to. The database keeps
 * only the SHA-256 of the 32-byte secret, which the person sees once. The
 * file holds only the person's own items, read with the rights they have at
 * that moment: a deactivated person, or one without tasks.work, gets nothing.
 */
const WORK = "tasks.work" as const;
const DAY_MS = 86_400_000;
/** What the file covers (the plan: 60 days back, a year ahead). */
const BACK_DAYS = 60;
const AHEAD_DAYS = 365;
/** listCalendar reads at most 62 days at a time. */
const STEP_DAYS = 60;
/** The last read is noted at most this often, so polling apps don't write each time. */
const TOUCH_MS = 15 * 60_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

interface Deps {
  now?: () => Date;
}

const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export interface CalendarLinkState {
  active: boolean;
  createdAt: Date | null;
  lastReadAt: Date | null;
}

/** Whether the reader has a link now, and when it was made and last read. */
export async function getMyCalendarLink(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<CalendarLinkState> {
  authorize(ctx, WORK);
  const me = actingUser(ctx, WORK);
  const row = await selectLiveFeed(db, { userId: me });
  return {
    active: Boolean(row),
    createdAt: row?.createdAt ?? null,
    lastReadAt: row?.lastReadAt ?? null,
  };
}

/** A new link for the reader; the old one stops working. The secret is returned only here. */
export async function createCalendarLink(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<{ token: string }> {
  authorize(ctx, WORK);
  const me = actingUser(ctx, WORK);
  const at = clock(deps);
  const token = randomBytes(32).toString("base64url");
  await inTransaction(db, async (tx) => {
    // Two clicks at once: the second waits, then replaces the first link.
    await lockFeedOwner(tx, me);
    const replaced = await revokeFeed(tx, me, at);
    const id = newId();
    await insertFeed(tx, { id, userId: me, tokenHash: hashOf(token), createdAt: at });
    await recordAudit(tx, ctx, {
      action: "tasks.calendar_link.create",
      entityType: "calendar_feed",
      entityId: id,
      before: replaced ? { replaced } : null,
      after: { userId: me },
    });
  });
  return { token };
}

/** Stops the reader's link; nothing to stop is not an error. */
export async function stopCalendarLink(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WORK);
  const me = actingUser(ctx, WORK);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const id = await revokeFeed(tx, me, at);
    if (!id) return;
    await recordAudit(tx, ctx, {
      action: "tasks.calendar_link.stop",
      entityType: "calendar_feed",
      entityId: id,
      before: { userId: me },
      after: null,
    });
  });
}

/**
 * The calendar file for a link, or null for an unknown, stopped or
 * malformed one, and for a person who may no longer use tasks. There is no
 * signed-in actor: the secret is the credential (like ADR-111's links).
 */
export async function readCalendarFeed(
  db: DbExecutor,
  input: { token: string; name: string },
  deps: Deps = {},
): Promise<string | null> {
  if (!TOKEN.test(input.token)) return null;
  const row = await selectLiveFeed(db, { tokenHash: hashOf(input.token) });
  if (!row) return null;
  const now = clock(deps);
  const actor = await actorOnBehalfOf(db, {
    userId: row.userId,
    job: "tasks.calendar-feed",
    requestId: newId(),
    now,
  });
  if (!actor || !can(actor, WORK)) return null;
  const items = await ownItems(db, actor, now);
  if (!row.lastReadAt || now.getTime() - row.lastReadAt.getTime() >= TOUCH_MS) {
    await touchFeed(db, row.id, now);
  }
  return toICalendar({ name: input.name, stamp: now, events: items.flatMap(feedEvent) });
}

/** The person's own tasks and meetings over the file's range, each once. */
async function ownItems(db: DbExecutor, actor: ActorContext, now: Date): Promise<CalendarItem[]> {
  const end = now.getTime() + AHEAD_DAYS * DAY_MS;
  const seen = new Set<string>();
  const items: CalendarItem[] = [];
  for (let from = now.getTime() - BACK_DAYS * DAY_MS; from < end; from += STEP_DAYS * DAY_MS) {
    const to = Math.min(from + STEP_DAYS * DAY_MS, end);
    const chunk = await listCalendar(db, actor, {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      side: "mine",
    });
    for (const item of chunk) {
      const key =
        item.kind === "task"
          ? `t:${item.id}`
          : item.kind === "meeting"
            ? `m:${item.id}:${item.occurrenceOn}`
            : null;
      if (key === null || seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
  }
  return items;
}

/**
 * Open tasks given to the person, and meetings they take part in and did
 * not decline. A Global Admin's view of others' meetings is left out: the
 * file is the person's own calendar. Descriptions never go out (a calendar
 * app may copy them to another company's cloud).
 */
function feedEvent(item: CalendarItem): FeedEvent[] {
  if (item.kind === "task") {
    if (item.status !== "open") return [];
    const timed = item.start !== null && item.end !== null;
    return [
      {
        uid: `t-${item.id}`,
        title: item.title,
        start: timed ? item.start! : item.dueOn,
        end: timed ? item.end! : plusDays(item.dueOn, 1),
        allDay: !timed,
        location: null,
        tentative: false,
        free: true,
      },
    ];
  }
  if (item.kind !== "meeting" || item.myAnswer === null || item.myAnswer === "not_going") {
    return [];
  }
  return [
    {
      uid: `m-${item.id}-${item.occurrenceOn}`,
      title: item.title,
      start: item.allDay ? chisinauWall(item.start).day : item.start,
      end: item.allDay ? chisinauWall(item.end).day : item.end,
      allDay: item.allDay,
      location: item.location,
      tentative: item.myAnswer === "pending" || item.myAnswer === "maybe",
    },
  ];
}
