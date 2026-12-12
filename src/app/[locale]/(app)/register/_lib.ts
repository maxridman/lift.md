import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ZodError } from "zod";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import { newId } from "@/platform/ids";
import { DomainError, ValidationFailed } from "@/platform/problem";

/** The signed-in actor with register.read; without it the page does not exist. */
export async function registerReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.read")) notFound();
  return actor;
}

/** An unknown or malformed id is a 404, like any id the caller may not see. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof DomainError || error instanceof ZodError) notFound();
    throw error;
  }
}

/** A stale or edited cursor in the URL falls back to the first page. */
export async function firstPageOnBadCursor<T>(
  load: (cursor: string | null) => Promise<T>,
  cursor: string | null,
) {
  try {
    return await load(cursor);
  } catch (error) {
    if (cursor !== null && error instanceof ValidationFailed) return load(null);
    throw error;
  }
}

export function toSearchParams(
  raw: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") out.set(k, v);
    else if (Array.isArray(v) && v[0] !== undefined) out.set(k, v[0]);
  }
  return out;
}
