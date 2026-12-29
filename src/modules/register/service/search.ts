import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";

import {
  selectClientNames,
  selectClientPage,
  selectElevatorIdByCode,
  selectElevatorMatches,
  selectElevatorPage,
  selectElevatorsNear,
} from "../db/register";
import { liftCodesIn } from "../engine/elevator-code";
import { matchWords } from "../engine/match-words";
import { serialsIn } from "../engine/serial";
import { holdsName } from "../engine/names-in-text";
import { type Deps, nowOf } from "./common";

export interface RegisterHit {
  kind: "client" | "elevator";
  id: string;
  label: string;
  hint: string;
}

/**
 * The shell's global search over real records (register.read): up to five
 * clients (name, short name or IDNO) and five elevators (code, address,
 * client, serial number). Fewer than two characters find nothing.
 */
export async function searchRegister(
  db: Db,
  ctx: ActorContext,
  input: { q: string },
  deps: Deps = {},
): Promise<RegisterHit[]> {
  authorize(ctx, "register.read");
  const q = input.q.trim().slice(0, 200);
  if (q.length < 2) return [];
  const [clients, elevators] = await Promise.all([
    selectClientPage(db, { q, archived: false, after: null, limit: 5 }),
    selectElevatorPage(db, { q, day: todayInChisinau(nowOf(deps)), after: null, limit: 5 }),
  ]);
  return [
    ...clients.map((c) => ({
      kind: "client" as const,
      id: c.id,
      label: c.legalName,
      hint: c.idno ?? "",
    })),
    ...elevators.map((e) => ({
      kind: "elevator" as const,
      id: e.id,
      label: `${e.internalCode} · ${e.addressLine}${e.entrance ? `, ${e.entrance}` : ""}`,
      hint: e.clientName,
    })),
  ];
}

/** Whether a text that is about to leave the CRM names a client (ADR-108). */
export async function mentionsClient(
  db: DbExecutor,
  ctx: ActorContext,
  input: { text: string },
): Promise<boolean> {
  authorize(ctx, "register.read");
  return holdsName(input.text, await selectClientNames(db));
}

export interface ElevatorMatch {
  id: string;
  internalCode: string;
  /** "str. Ismail 15, sc. 2" for a button. */
  label: string;
  clientName: string;
}

/**
 * Elevators for a free-text description (the Telegram picker, M5, ADR-063):
 * up to `limit` active lifts by how many of the words match their code,
 * address or client, or by a whole serial number; `preferIds` (a technician's own lifts) rank first among
 * equals, and alone, without words, they are the answer.
 */
export async function matchElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: {
    q: string;
    preferIds?: readonly string[];
    limit?: number;
    /** Only lifts a servicing contract covers on this day ("YYYY-MM-DD"). */
    servicedOn?: string;
  },
): Promise<ElevatorMatch[]> {
  authorize(ctx, "register.read");
  const text = input.q.slice(0, 1000);
  const words = matchWords(text);
  const prefer = z
    .array(z.uuid())
    .max(500)
    .parse(input.preferIds ?? []);
  const limit = Math.min(Math.max(input.limit ?? 5, 1), 10);
  const servicedOn = input.servicedOn === undefined ? null : z.iso.date().parse(input.servicedOn);
  const rows = await selectElevatorMatches(db, {
    words,
    serials: serialsIn(text),
    prefer,
    limit,
    servicedOn,
  });
  return rows.map((r) => ({
    id: r.id,
    internalCode: r.internalCode,
    label: [r.addressLine, r.entrance].filter(Boolean).join(", "),
    clientName: r.clientName,
  }));
}

/** A point on the map (a phone's shared location) and how precise it is. */
export const nearSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** The phone's own accuracy in metres; it widens the search, up to a limit. */
  accuracyM: z.number().min(0).max(100_000).nullish(),
  limit: z.number().int().min(1).max(10).optional(),
  /** Only lifts a servicing contract covers on this day (the maintenance group, bot v2). */
  servicedOn: z.iso.date().optional(),
});

/** How far from a shared location a pinned lift may be, before the phone's accuracy (500 m: CRM revision 2 T1, Max 2026-12-15; was 150 m). */
export const NEAR_RADIUS_M = 500;
const MAX_NEAR_RADIUS_M = 1000;

/**
 * Active elevators whose building's pin is near a point, nearest first (the
 * Telegram bot: a technician shares a location, Max 2026-12-14). Lifts of
 * buildings without a house-precise pin can't be found this way.
 */
export async function findElevatorsNear(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof nearSchema>,
): Promise<(ElevatorMatch & { distanceM: number })[]> {
  authorize(ctx, "register.read");
  const { lat, lon, accuracyM, limit, servicedOn } = nearSchema.parse(input);
  const radiusM = Math.min(NEAR_RADIUS_M + Math.round(accuracyM ?? 0), MAX_NEAR_RADIUS_M);
  const rows = await selectElevatorsNear(db, {
    lat,
    lon,
    radiusM,
    limit: limit ?? 5,
    servicedOn: servicedOn ?? null,
  });
  return rows.map((r) => ({
    id: r.id,
    internalCode: r.internalCode,
    label: [r.addressLine, r.entrance].filter(Boolean).join(", "),
    clientName: r.clientName,
    distanceM: r.distanceM,
  }));
}

/** The active elevator the first known ID in free text names ("L10001", "l-10001"), if any. */
export async function findElevatorByCode(
  db: DbExecutor,
  ctx: ActorContext,
  input: { text: string },
): Promise<{ id: string; internalCode: string } | null> {
  authorize(ctx, "register.read");
  // Every ID is tried in turn, so a number that only looks like one never hides a real ID.
  for (const code of liftCodesIn(input.text.slice(0, 1000)).slice(0, 5)) {
    const id = await selectElevatorIdByCode(db, code);
    if (id) return { id, internalCode: code };
  }
  return null;
}
