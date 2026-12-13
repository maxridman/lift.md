import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";

import { type CompanyProfileRow, selectCompanyProfile, upsertCompanyProfile } from "../db/approval";
import { companyProfileSchema } from "../schemas";
import { actingUser } from "./generate";

/** Billing settings (VAT rules and the company's document details) share one permission. */
const SETTINGS = "billing.vat_rule.write" as const;

export type CompanyProfile = Omit<CompanyProfileRow, "id">;

/** The supplier details printed on documents, or null before they are entered. */
export async function getCompanyProfile(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<CompanyProfile | null> {
  authorize(ctx, "billing.read");
  const row = await selectCompanyProfile(db);
  if (!row) return null;
  return {
    legalName: row.legalName,
    idno: row.idno,
    vatCode: row.vatCode,
    officeAddress: row.officeAddress,
    legalAddress: row.legalAddress,
    phone: row.phone,
    email: row.email,
    website: row.website,
    iban: row.iban,
    bankName: row.bankName,
    signerName: row.signerName,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

/**
 * The supplier details for another module's documents (sales offers,
 * ADR-059), without an actor: reached only through the sales
 * SupplierDetails port wired in src/composition. They are printed on every
 * document the company sends, so nothing here is confidential.
 */
export async function documentSupplier(db: DbExecutor): Promise<DocumentSupplier | null> {
  const row = await selectCompanyProfile(db);
  if (!row) return null;
  return {
    legalName: row.legalName,
    idno: row.idno,
    vatCode: row.vatCode,
    officeAddress: row.officeAddress,
    legalAddress: row.legalAddress,
    phone: row.phone,
    email: row.email,
    website: row.website,
    iban: row.iban,
    bankName: row.bankName,
    signerName: row.signerName,
  };
}
export type DocumentSupplier = Omit<CompanyProfile, "updatedAt" | "updatedBy">;

/** Saves the supplier details; documents approved earlier keep their own copy. */
export async function saveCompanyProfile(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof companyProfileSchema>,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, SETTINGS);
  const data = companyProfileSchema.parse(input);
  const by = actingUser(ctx, SETTINGS);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const before = await selectCompanyProfile(tx);
    const row = {
      legalName: data.legalName,
      idno: data.idno,
      vatCode: data.vatCode ?? null,
      officeAddress: data.officeAddress,
      legalAddress: data.legalAddress,
      phone: data.phone ?? null,
      email: data.email ?? null,
      website: data.website ?? null,
      iban: data.iban ?? null,
      bankName: data.bankName ?? null,
      signerName: data.signerName,
      updatedAt: now,
      updatedBy: by,
    };
    await upsertCompanyProfile(tx, row);
    await recordAudit(tx, ctx, {
      action: "billing.company_profile.save",
      entityType: "company_profile",
      entityId: "1",
      before: before ? { ...before, updatedAt: before.updatedAt.toISOString() } : null,
      after: { ...row, updatedAt: now.toISOString() },
    });
  });
}
