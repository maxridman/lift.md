/**
 * The state register in the client screens (ADR-062, plan steps 6 and 7):
 * company search for the New Client form, the "State register" panel,
 * "Update from register" and the client watch. The register never reads
 * companydir tables: everything comes through the `CompanyLookup` port,
 * which authorizes `companydir.read` itself.
 */
import { z } from "zod";

import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import { selectClient, selectClientsByIdno, selectClientsWithIdno } from "../db/register";
import { sameText, shortLegalForm } from "../engine/legal-form";
import type {
  CompanyLookup,
  RegisterCompany,
  RegisterCompanyChange,
  RegisterCompanyDetail,
} from "../ports";
import { type RegisterField, updateFromRegisterSchema } from "../schemas";
import { type ClientWriteResult, updateClient } from "./clients";
import type { Deps } from "./common";

export interface CompanyDeps extends Deps {
  /** Wired by composition; the functions here fail closed without it. */
  companyLookup?: CompanyLookup;
}

const WRITE = "register.client.write" satisfies PermissionCode;
const READ = "register.read" satisfies PermissionCode;
const WATCH = "companydir.watch" satisfies PermissionCode;
const DIR_READ = "companydir.read" satisfies PermissionCode;

function lookupOf(deps: CompanyDeps): CompanyLookup {
  if (!deps.companyLookup)
    throw new Error("register needs deps.companyLookup (wired by composition)");
  return deps.companyLookup;
}

/** A register company as the New Client form offers it. */
export interface CompanyOption extends RegisterCompany {
  /** The short legal form the client form takes (SRL, ÎI ...), or null. */
  legalFormShort: string | null;
  /** A client of ours that already has this IDNO. */
  existingClient: { id: string; legalName: string } | null;
}

export const lookupCompaniesSchema = z.object({ q: z.string().trim().max(200) });

/** Companies by name or IDNO for the New Client form (register.client.write, companydir.read). */
export async function lookupCompanies(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof lookupCompaniesSchema>,
  deps: CompanyDeps = {},
): Promise<CompanyOption[]> {
  authorize(ctx, WRITE);
  const { q } = lookupCompaniesSchema.parse(input);
  return asOptions(db, await lookupOf(deps).search(db, ctx, q));
}

/**
 * Register hits with the short legal form and the client of ours that has
 * the IDNO (archived clients too: the IDNO is unique across all of them).
 */
async function asOptions(db: Db, hits: RegisterCompany[]): Promise<CompanyOption[]> {
  const idnos = hits.flatMap((h) => (h.idno ? [h.idno] : []));
  const ours = new Map(
    (await selectClientsByIdno(db, idnos)).map((c) => [
      c.idno,
      { id: c.id, legalName: c.legalName },
    ]),
  );
  return hits.map((h) => ({
    ...h,
    legalFormShort: shortLegalForm(h.legalForm),
    existingClient: (h.idno && ours.get(h.idno)) || null,
  }));
}

/** Results on the Company Search page (more than the form's autocomplete). */
const BROWSE_LIMIT = 20;

/**
 * Company Search in the Clients section (register.read, companydir.read;
 * ADR-062, Max 2026-12-13): register companies by name or IDNO, each with
 * the client of ours that already has its IDNO.
 */
export async function browseCompanies(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof lookupCompaniesSchema>,
  deps: CompanyDeps = {},
): Promise<CompanyOption[]> {
  authorize(ctx, READ);
  authorize(ctx, DIR_READ);
  const { q } = lookupCompaniesSchema.parse(input);
  return asOptions(db, await lookupOf(deps).search(db, ctx, q, BROWSE_LIMIT));
}

/** One register company on the Company Search detail page. */
export interface RegisterCompanyView {
  company: RegisterCompanyDetail;
  /** The short legal form the client form takes (SRL, ÎI ...), or null. */
  legalFormShort: string | null;
  /** The first administrator, prefilled as the New Client form's administrator. */
  administrator: string | null;
  /** A client of ours (archived too) that already has this IDNO. */
  existingClient: { id: string; legalName: string } | null;
}

/**
 * Everything the register copy has about one company, by IDNO (register.read,
 * companydir.read): status, legal form, address, dates, leaders, founders
 * with shares, activities and the snapshot date. Null when it isn't there.
 */
export async function getRegisterCompany(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof companyByIdnoSchema>,
  deps: CompanyDeps = {},
): Promise<RegisterCompanyView | null> {
  authorize(ctx, READ);
  authorize(ctx, DIR_READ);
  const { idno } = companyByIdnoSchema.parse(input);
  const company = await lookupOf(deps).byIdno(db, ctx, idno);
  if (!company) return null;
  const [ours] = await selectClientsByIdno(db, [idno]);
  return {
    company,
    legalFormShort: shortLegalForm(company.legalForm),
    administrator: administratorOf(company),
    existingClient: ours ? { id: ours.id, legalName: ours.legalName } : null,
  };
}

export const companyByIdnoSchema = z.object({ idno: z.string().regex(/^[0-9]{13}$/) });

/** The company's first administrator (as the register names the role), or null. */
export function administratorOf(company: RegisterCompanyDetail): string | null {
  const admin = company.roles.find((r) => r.kind === "administrator");
  return admin?.personName ?? null;
}

/** What the form adds when a company is picked from the register. */
export interface CompanyForForm {
  administrator: string | null;
  snapshotDate: string | null;
  /** Leaders other than administrators, with the role as the register writes it. */
  otherLeaders: { personName: string; roleText: string | null }[];
}

/** The picked company's administrator and other leaders (register.client.write). */
export async function companyForClientForm(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof companyByIdnoSchema>,
  deps: CompanyDeps = {},
): Promise<CompanyForForm | null> {
  authorize(ctx, WRITE);
  const { idno } = companyByIdnoSchema.parse(input);
  const company = await lookupOf(deps).byIdno(db, ctx, idno);
  if (!company) return null;
  return {
    administrator: administratorOf(company),
    snapshotDate: company.snapshotDate,
    otherLeaders: company.roles
      .filter((r) => r.kind !== "administrator" && r.kind !== "founder")
      .map((r) => ({ personName: r.personName, roleText: r.roleText })),
  };
}

export interface RegisterDifference {
  field: RegisterField;
  client: string | null;
  register: string;
}

export type ClientRegisterInfo =
  | { state: "no_idno" }
  | { state: "not_found"; idno: string }
  | {
      state: "found";
      company: RegisterCompanyDetail;
      differences: RegisterDifference[];
    };

/** Where the client's name, legal form and address differ from the register. */
export function registerDifferences(
  client: { legalName: string; legalForm: string | null; legalAddress: string },
  company: RegisterCompany,
): RegisterDifference[] {
  const out: RegisterDifference[] = [];
  if (company.name && !sameText(client.legalName, company.name)) {
    out.push({ field: "legalName", client: client.legalName, register: company.name });
  }
  const form = shortLegalForm(company.legalForm);
  if (form && !sameText(client.legalForm, form)) {
    out.push({ field: "legalForm", client: client.legalForm, register: form });
  }
  if (company.address && !sameText(client.legalAddress, company.address)) {
    out.push({ field: "legalAddress", client: client.legalAddress, register: company.address });
  }
  return out;
}

/** The "State register" panel of a client (register.read, companydir.read). */
export async function getClientRegisterInfo(
  db: Db,
  ctx: ActorContext,
  input: { clientId: string },
  deps: CompanyDeps = {},
): Promise<ClientRegisterInfo> {
  authorize(ctx, READ);
  const clientId = z.uuid().parse(input.clientId);
  const row = await selectClient(db, clientId);
  if (!row) throw new NotFound();
  if (!row.idno) return { state: "no_idno" };
  const company = await lookupOf(deps).byIdno(db, ctx, row.idno);
  if (!company) return { state: "not_found", idno: row.idno };
  return { state: "found", company, differences: registerDifferences(row, company) };
}

/**
 * "Update from register" (register.client.write, companydir.read): copies the
 * chosen fields from the register, read again here rather than trusted from
 * the browser, through `updateClient` (audited with the source and snapshot,
 * refused when the client changed since the user saw it). Refused with
 * `register_changed` when the register copy is from another snapshot than
 * the one the page showed, so the user never applies values they didn't see.
 */
export async function updateClientFromRegister(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateFromRegisterSchema>,
  deps: CompanyDeps = {},
): Promise<ClientWriteResult> {
  authorize(ctx, WRITE);
  const { clientId, expectedUpdatedAt, registerSnapshotDate, fields } =
    updateFromRegisterSchema.parse(input);
  const row = await selectClient(db, clientId);
  if (!row || !row.idno) throw new NotFound();
  const company = await lookupOf(deps).byIdno(db, ctx, row.idno);
  if (!company) throw new NotFound();
  if (company.snapshotDate !== registerSnapshotDate) throw new Conflict("register_changed");
  const chosen = new Map(
    registerDifferences(row, company)
      .filter((d) => fields.includes(d.field))
      .map((d) => [d.field, d.register]),
  );
  return updateClient(
    db,
    ctx,
    {
      clientId,
      expectedUpdatedAt,
      legalName: chosen.get("legalName") ?? row.legalName,
      shortName: row.shortName,
      legalForm: chosen.get("legalForm") ?? row.legalForm,
      idno: row.idno,
      vatPayerCode: row.vatPayerCode,
      legalAddress: chosen.get("legalAddress") ?? row.legalAddress,
      email: row.email,
      phone: row.phone,
      documentLocale: row.documentLocale as "ro" | "ru",
      externalRef: row.externalRef,
      notes: row.notes,
    },
    deps,
    { source: "state_register", registerSnapshotDate: company.snapshotDate },
  );
}

export interface ClientRegisterChange extends RegisterCompanyChange {
  clientId: string;
  clientName: string;
}

/**
 * The client watch (companydir.watch, register.read, companydir.read): status,
 * leader and founder changes of our current clients' companies in the recent
 * register snapshots, newest first.
 */
export async function listClientRegisterChanges(
  db: Db,
  ctx: ActorContext,
  input: Record<string, never> = {},
  deps: CompanyDeps = {},
): Promise<ClientRegisterChange[]> {
  authorize(ctx, WATCH);
  authorize(ctx, READ);
  z.object({}).strict().parse(input);
  const clients = await selectClientsWithIdno(db);
  const byIdno = new Map<string, { id: string; legalName: string }[]>();
  for (const c of clients) {
    if (!c.idno) continue;
    byIdno.set(c.idno, [...(byIdno.get(c.idno) ?? []), c]);
  }
  if (byIdno.size === 0) return [];
  const changes = await lookupOf(deps).changesForIdnos(db, ctx, [...byIdno.keys()]);
  return changes.flatMap((change) =>
    (byIdno.get(change.idno) ?? []).map((c) => ({
      ...change,
      clientId: c.id,
      clientName: c.legalName,
    })),
  );
}
