import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";

import {
  selectClientPage,
  selectElevatorIdByCode,
  selectElevatorMatches,
  selectElevatorPage,
} from "../db/register";
import { liftCodeIn, matchWords } from "../engine/match-words";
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
 * address or client; `preferIds` (a technician's own lifts) rank first among
 * equals, and alone, without words, they are the answer.
 */
export async function matchElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: { q: string; preferIds?: readonly string[]; limit?: number },
): Promise<ElevatorMatch[]> {
  authorize(ctx, "register.read");
  const words = matchWords(input.q.slice(0, 1000));
  const prefer = z
    .array(z.uuid())
    .max(500)
    .parse(input.preferIds ?? []);
  const limit = Math.min(Math.max(input.limit ?? 5, 1), 10);
  const rows = await selectElevatorMatches(db, { words, prefer, limit });
  return rows.map((r) => ({
    id: r.id,
    internalCode: r.internalCode,
    label: [r.addressLine, r.entrance].filter(Boolean).join(", "),
    clientName: r.clientName,
  }));
}

/** The active elevator a lift code in free text names ("L-000123", "L 123"), if any. */
export async function findElevatorByCode(
  db: DbExecutor,
  ctx: ActorContext,
  input: { text: string },
): Promise<{ id: string; internalCode: string } | null> {
  authorize(ctx, "register.read");
  const code = liftCodeIn(input.text.slice(0, 1000));
  const id = code ? await selectElevatorIdByCode(db, code) : undefined;
  return code && id ? { id, internalCode: code } : null;
}
