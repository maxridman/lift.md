import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { checkIdno } from "@/platform/idno";

import {
  type CompanyDetail,
  type CompanyHit,
  type NameCandidate,
  selectByCode,
  selectByIdno,
  selectNameNearest,
  selectNamePrefix,
} from "../db/search";
import { normalizeCompanyName } from "../engine/normalize";
import { longestWords, rankNameCandidates } from "../engine/rank";

export type { CompanyDetail, CompanyHit };

const MAX_LIMIT = 20;
/** Prefix hits read in index order; exact names come first among them. */
const PREFIX_POOL = 100;
/**
 * Nearest names by word similarity (GiST KNN), filtered on each of up to two
 * longest query words of 3 or more characters.
 */
const NEAREST_PER_WORD = 10;
const KNN_WORDS = 2;

export const searchCompaniesSchema = z.object({
  q: z.string().trim().max(200),
  // Autocomplete: a larger limit is clamped to 20, not refused.
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .default(10)
    .transform((n) => Math.min(n, MAX_LIMIT)),
});

/**
 * Search by name or IDNO (companydir.read; ADR-062). Digits from 4 up look up
 * codes by prefix; a name needs at least 2 characters after folding. Names
 * are searched in two phases: prefix hits first; when they don't fill the
 * limit, the nearest names by word similarity among those that contain
 * something like the longest query words (from 3 characters). Candidates are
 * ranked in engine/rank.ts. Each query reads a bounded number of index rows.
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
  const prefixed = await selectNamePrefix(db, norm, PREFIX_POOL);
  // Prefix hits outrank every other match, so enough of them settle it.
  let candidates = prefixed;
  if (prefixed.length < limit) {
    // With the exact name found, one word is enough to fill in similar names;
    // otherwise two, so a typo in one word still finds the name.
    const exact = prefixed.some((c) => c.nameNorm === norm);
    const words = longestWords(norm, exact ? 1 : KNN_WORDS);
    const nearest = await selectNameNearest(db, norm, words, NEAREST_PER_WORD);
    candidates = [...prefixed, ...nearest];
  }
  return rankNameCandidates(norm, candidates, limit).map(toCompanyHit);
}

/** A candidate without its ranking fields, as the API returns it. */
function toCompanyHit(candidate: NameCandidate): CompanyHit {
  return {
    id: candidate.id,
    idno: candidate.idno,
    legacyCode: candidate.legacyCode,
    name: candidate.name,
    legalForm: candidate.legalForm,
    address: candidate.address,
    status: candidate.status,
    registeredOn: candidate.registeredOn,
    liquidatedOn: candidate.liquidatedOn,
  };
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
