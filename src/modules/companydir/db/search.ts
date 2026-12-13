import { sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

/**
 * Company search over the register copy (ADR-046, ADR-062, plan step 5). Every
 * query here is a bounded index scan, so its cost doesn't grow with how many
 * companies match:
 * - codes: IDNO and legacy-code prefixes in index order (text_pattern_ops);
 * - names: prefix hits in index order (text_pattern_ops), then the nearest
 *   names by word similarity (GiST KNN on `q <<-> name_norm`).
 * The service ranks the candidates (engine/rank.ts).
 */
export interface CompanyHit {
  id: string;
  idno: string | null;
  legacyCode: string | null;
  name: string;
  legalForm: string | null;
  address: string | null;
  status: string;
  registeredOn: string | null;
  liquidatedOn: string | null;
}

/** A name candidate with what the ranking needs. */
export interface NameCandidate extends CompanyHit {
  nameNorm: string;
  /** word_similarity(q, name_norm), 0 to 1. */
  similarity: number;
}

type HitRow = {
  id: string;
  idno: string | null;
  legacy_code: string | null;
  name: string;
  legal_form: string | null;
  address: string | null;
  status: string;
  registered_on: string | null;
  liquidated_on: string | null;
};

const toHit = (r: HitRow): CompanyHit => ({
  id: r.id,
  idno: r.idno,
  legacyCode: r.legacy_code,
  name: r.name,
  legalForm: r.legal_form,
  address: r.address,
  status: r.status,
  registeredOn: r.registered_on,
  liquidatedOn: r.liquidated_on,
});

const COLUMNS = sql`c.id, c.idno, c.legacy_code, c.name, c.legal_form, c.address, c.status::text AS status,
  c.registered_on::text AS registered_on, c.liquidated_on::text AS liquidated_on`;

/**
 * Companies whose IDNO or legacy code starts with `digits`, in code order
 * (an exact code sorts first). `ORDER BY ... USING ~<~` is the order of the
 * text_pattern_ops indexes, so each branch reads at most `limit` index entries.
 */
export async function selectByCode(
  db: DbExecutor,
  digits: string,
  limit: number,
): Promise<CompanyHit[]> {
  const prefix = `${likeEscape(digits)}%`;
  const result = await db.execute<HitRow & { code: string }>(sql`
    (SELECT ${COLUMNS}, c.idno AS code FROM companydir.company c
      WHERE c.idno LIKE ${prefix} ORDER BY c.idno USING ~<~ LIMIT ${limit})
    UNION ALL
    (SELECT ${COLUMNS}, c.legacy_code AS code FROM companydir.company c
      WHERE c.legacy_code LIKE ${prefix} ORDER BY c.legacy_code USING ~<~ LIMIT ${limit})`);
  return result.rows
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.id < b.id ? -1 : 1))
    .slice(0, limit)
    .map(toHit);
}

const CANDIDATE_COLUMNS = (norm: string) =>
  sql`${COLUMNS}, c.name_norm, word_similarity(${norm}, c.name_norm) AS similarity`;

type CandidateRow = HitRow & { name_norm: string; similarity: number };

const toCandidate = (r: CandidateRow): NameCandidate => ({
  ...toHit(r),
  nameNorm: r.name_norm,
  similarity: Number(r.similarity),
});

/**
 * Up to `limit` names that start with `norm` (already folded), in the order
 * of the text_pattern_ops index, so exact names come first.
 */
export async function selectNamePrefix(
  db: DbExecutor,
  norm: string,
  limit: number,
): Promise<NameCandidate[]> {
  const result = await db.execute<CandidateRow>(sql`
    SELECT ${CANDIDATE_COLUMNS(norm)} FROM companydir.company c
     WHERE c.name_norm LIKE ${`${likeEscape(norm)}%`}
     ORDER BY c.name_norm USING ~<~ LIMIT ${limit}`);
  return result.rows.map(toCandidate);
}

/**
 * For each of `words`, the `limit` names nearest to `norm` by word similarity
 * among those that contain something like that word (`word <% name_norm`, at
 * pg_trgm.word_similarity_threshold, 0.6 by default). Filtering on a word
 * keeps the GiST KNN scan to the index pages that can hold it: a KNN scan on
 * a long query alone reads most of the index. Two words let a typo in one of
 * them still find the name through the other. Results may repeat. On a pool
 * the scans run on separate connections at the same time.
 */
export async function selectNameNearest(
  db: DbExecutor,
  norm: string,
  words: readonly string[],
  limit: number,
): Promise<NameCandidate[]> {
  // One statement per word, sent together: on a pool they run side by side.
  const results = await Promise.all(
    words.map((word) =>
      db.execute<CandidateRow>(sql`
        SELECT ${CANDIDATE_COLUMNS(norm)} FROM companydir.company c
         WHERE ${word} <% c.name_norm
         ORDER BY ${norm} <<-> c.name_norm LIMIT ${limit}`),
    ),
  );
  return results.flatMap((result) => result.rows.map(toCandidate));
}

export interface CompanyDetail extends CompanyHit {
  cuatm: string | null;
  duplicateCode: boolean;
  snapshotDate: string | null;
  roles: { kind: string; personName: string; roleText: string | null; shareBp: number | null }[];
  activities: { code: string; licensed: boolean; name: string | null }[];
}

/** The company for an IDNO: the row keyed by the IDNO itself first (duplicates have a suffix). */
export async function selectByIdno(db: DbExecutor, idno: string): Promise<CompanyDetail | null> {
  const result = await db.execute<
    HitRow & { cuatm: string | null; duplicate_code: boolean; snapshot_date: string | null }
  >(sql`
    SELECT ${COLUMNS}, c.cuatm, c.duplicate_code, s.snapshot_date::text AS snapshot_date
      FROM companydir.company c JOIN companydir.snapshot s ON s.id = c.last_seen_snapshot
     WHERE c.idno = ${idno}
     ORDER BY (c.source_key = ${idno}) DESC, c.id
     LIMIT 1`);
  const row = result.rows[0];
  if (!row) return null;
  const roles = await db.execute<{
    kind: string;
    person_name: string;
    role_text: string | null;
    share_bp: number | null;
  }>(sql`
    SELECT kind::text AS kind, person_name, role_text, share_bp FROM companydir.company_role
     WHERE company_id = ${row.id} AND valid_to_snapshot IS NULL
     ORDER BY kind = 'founder', person_name`);
  // Unlicensed activities are named from the newest CAEM version that has the code.
  const activities = await db.execute<{ code: string; licensed: boolean; name: string | null }>(sql`
    SELECT a.code, a.licensed,
           (SELECT ac.name FROM companydir.activity_code ac
             WHERE ac.licensed = a.licensed AND ac.code = a.code ORDER BY ac.version DESC LIMIT 1) AS name
      FROM companydir.company_activity a WHERE a.company_id = ${row.id}
     ORDER BY a.licensed, a.code`);
  return {
    ...toHit(row),
    cuatm: row.cuatm,
    duplicateCode: row.duplicate_code,
    snapshotDate: row.snapshot_date,
    roles: roles.rows.map((r) => ({
      kind: r.kind,
      personName: r.person_name,
      roleText: r.role_text,
      shareBp: r.share_bp,
    })),
    activities: activities.rows,
  };
}
