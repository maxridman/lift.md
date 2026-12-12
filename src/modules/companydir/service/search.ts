import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { checkIdno } from "@/platform/idno";

import {
  type CompanyDetail,
  type CompanyHit,
  selectByCode,
  selectByIdno,
  selectByName,
} from "../db/search";
import { normalizeCompanyName } from "../engine/normalize";

export type { CompanyDetail, CompanyHit };

export const searchCompaniesSchema = z.object({
  q: z.string().trim().max(200),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

/**
 * Search by name or IDNO (companydir.read). Digits from 4 up look up codes
 * by prefix; a name needs at least 2 characters after folding.
 */
export async function searchCompanies(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof searchCompaniesSchema>,
): Promise<CompanyHit[]> {
  authorize(ctx, "companydir.read");
  const { q, limit } = searchCompaniesSchema.parse(input);
  const digits = q.replace(/\s+/g, "");
  if (/^\d+$/.test(digits))
    return digits.length >= 4 ? selectByCode(db, digits.slice(0, 13), limit) : [];
  const norm = normalizeCompanyName(q);
  if (norm.length < 2) return [];
  return selectByName(db, norm, limit);
}

/** One company with its current leaders, founders and activities, or null. */
export async function getCompanyByIdno(
  db: Db,
  ctx: ActorContext,
  input: { idno: string },
): Promise<CompanyDetail | null> {
  authorize(ctx, "companydir.read");
  const idno = z.string().trim().parse(input.idno);
  if (checkIdno(idno) === "invalid") return null;
  return selectByIdno(db, idno);
}
