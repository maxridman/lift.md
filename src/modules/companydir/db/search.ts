import { sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

/**
 * Company search over the register copy (ADR-046). Digits look up the IDNO
 * or legacy code by prefix (text_pattern_ops indexes); anything else is
 * matched on `name_norm` with the trigram index. Ranking: exact name, then
 * prefix, then contains, then similarity; active companies before others.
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

const STATUS_RANK = sql`CASE c.status WHEN 'active' THEN 0 WHEN 'in_liquidation' THEN 1 WHEN 'insolvent' THEN 1 WHEN 'liquidated' THEN 2 ELSE 3 END`;
const COLUMNS = sql`c.id, c.idno, c.legacy_code, c.name, c.legal_form, c.address, c.status::text AS status,
  c.registered_on::text AS registered_on, c.liquidated_on::text AS liquidated_on`;

export async function selectByCode(
  db: DbExecutor,
  digits: string,
  limit: number,
): Promise<CompanyHit[]> {
  const prefix = `${likeEscape(digits)}%`;
  const result = await db.execute<HitRow>(sql`
    SELECT ${COLUMNS} FROM companydir.company c
     WHERE c.idno LIKE ${prefix} OR c.legacy_code LIKE ${prefix}
     ORDER BY (c.idno = ${digits} OR c.legacy_code = ${digits}) DESC, ${STATUS_RANK}, c.name, c.id
     LIMIT ${limit}`);
  return result.rows.map(toHit);
}

export async function selectByName(
  db: DbExecutor,
  norm: string,
  limit: number,
): Promise<CompanyHit[]> {
  const contains = `%${likeEscape(norm)}%`;
  const prefix = `${likeEscape(norm)}%`;
  const result = await db.execute<HitRow>(sql`
    SELECT ${COLUMNS} FROM companydir.company c
     WHERE c.name_norm LIKE ${contains} OR c.name_norm % ${norm}
     ORDER BY CASE WHEN c.name_norm = ${norm} THEN 0
                   WHEN c.name_norm LIKE ${prefix} THEN 1
                   WHEN c.name_norm LIKE ${contains} THEN 2 ELSE 3 END,
              ${STATUS_RANK},
              similarity(c.name_norm, ${norm}) DESC, c.name, c.id
     LIMIT ${limit}`);
  return result.rows.map(toHit);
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
