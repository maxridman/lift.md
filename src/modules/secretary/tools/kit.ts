import type { z } from "zod";

import { listStaff } from "@/modules/identity";
import { describeClients, describeElevators } from "@/modules/register";
import { can, type UserActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { cleanText, redactIdentifiers } from "@/platform/redact";

import { spokenLei } from "../engine/amount";
import { type CallLocale, MAX_TEXT, ROWS } from "../engine/limits";
import type { RefKind, Refs } from "./refs";

/**
 * What every tool of the voice secretary shares (ADR-123). A tool reads other
 * modules through their public functions with the caller's own rights, and
 * hands back named fields only: whatever a function starts to return later
 * stays out until someone adds it here.
 */
export interface ToolContext {
  db: Db;
  /** The caller, with their rights as they are at this question. */
  actor: UserActor;
  locale: CallLocale;
  now: Date;
  refs: Refs;
}

/** A record the answer is about, shown on the caller's screen as a link. */
export interface Link {
  kind: RefKind;
  id: string;
  label: string;
}
export interface ToolResult {
  data: Readonly<Record<string, unknown>>;
  links?: Link[];
}

export interface Tool {
  name: string;
  description: string;
  input: z.ZodObject;
  run(ctx: ToolContext, input: unknown): Promise<ToolResult>;
}

/** Keeps each tool's own input type; `runTool` has parsed the input by then. */
export function tool<S extends z.ZodObject>(spec: {
  name: string;
  description: string;
  input: S;
  run(ctx: ToolContext, input: z.output<S>): Promise<ToolResult>;
}): Tool {
  return { ...spec, run: (ctx, input) => spec.run(ctx, input as z.output<S>) };
}

/** Amounts leave in lei, rounded as people say them, with the exact one beside. */
export const lei = (bani: bigint | null | undefined): string | null =>
  bani === null || bani === undefined ? null : spokenLei(bani);
export const sumBani = <T>(rows: readonly T[], pick: (row: T) => bigint): bigint =>
  rows.reduce((sum, row) => sum + pick(row), 0n);

/** Text typed by people: identifiers replaced, cut short. Null stays null. */
export function text(value: string | null | undefined, max = MAX_TEXT): string | null {
  if (!value) return null;
  const clean = redactIdentifiers(cleanText(value, max * 4))
    .replaceAll(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean || null;
}

export const day = (at: Date | null | undefined): string | null =>
  at ? at.toLocaleDateString("sv-SE", { timeZone: "Europe/Chisinau" }) : null;
export const minute = (at: Date): string =>
  at.toLocaleString("sv-SE", { timeZone: "Europe/Chisinau" }).slice(0, 16);

/**
 * The first rows and how many there are. `complete` is false when the source
 * itself was cut, so its count and sums are not totals.
 */
export function listed<T, R>(
  rows: readonly T[],
  show: (row: T) => R,
  options: { cut?: boolean; shown?: number } = {},
): { count: number; complete: boolean; shown: number; rows: R[] } {
  const first = rows.slice(0, options.shown ?? ROWS);
  return {
    count: rows.length,
    complete: !options.cut,
    shown: first.length,
    rows: first.map(show),
  };
}

export const unknownRecord = (what: string): ToolResult => ({
  data: { error: `Unknown ${what}. Look it up by name first.` },
});

const REGISTER = "register.read";
/** Staff names are for those who can see the staff in the CRM's own pickers. */
const STAFF = "help.read";

/** Client names for rows that hold only ids; empty without the right to the register. */
export async function clientNames(
  ctx: ToolContext,
  ids: readonly (string | null | undefined)[],
): Promise<(id: string | null | undefined) => { client: string; name: string | null } | null> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const rows =
    wanted.length > 0 && can(ctx.actor, REGISTER)
      ? await describeClients(ctx.db, ctx.actor, { ids: wanted })
      : [];
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return (id) => {
    const name = id ? names.get(id) : undefined;
    return id && name ? { client: ctx.refs.of("client", id, name), name: text(name) } : null;
  };
}

/** Elevators by id: code, address and client. */
export async function elevatorLabels(
  ctx: ToolContext,
  ids: readonly (string | null | undefined)[],
): Promise<
  (id: string | null | undefined) => {
    elevator: string;
    code: string;
    address: string | null;
    client_name: string | null;
  } | null
> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const rows =
    wanted.length > 0 && can(ctx.actor, REGISTER)
      ? await describeElevators(ctx.db, ctx.actor, { ids: wanted })
      : [];
  const known = new Map(rows.map((r) => [r.id, r]));
  return (id) => {
    const e = id ? known.get(id) : undefined;
    if (!e) return null;
    return {
      elevator: ctx.refs.of("elevator", e.id, `${e.internalCode}, ${e.address}`),
      code: e.internalCode,
      address: text(e.address),
      client_name: text(e.clientName),
    };
  };
}

/** Names of active staff by id. */
export async function staffNames(
  ctx: ToolContext,
): Promise<(id: string | null | undefined) => string | null> {
  if (!can(ctx.actor, STAFF)) return () => null;
  const staff = await listStaff(ctx.db, ctx.actor, { permission: STAFF });
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return (id) => (id ? (names.get(id) ?? null) : null);
}

export const clientLink = (id: string, label: string): Link => ({ kind: "client", id, label });
export const elevatorLink = (id: string, label: string): Link => ({ kind: "elevator", id, label });
export const projectLink = (id: string, label: string): Link => ({ kind: "project", id, label });
