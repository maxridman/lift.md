import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, PeriodLocked } from "@/platform/problem";

import {
  endVatRule,
  insertVatRule,
  selectClosedFrom,
  selectOpenVatRule,
  selectVatRuleOn,
  selectVatRules,
  type VatRuleRow,
} from "../db/billing";
import { createVatRuleSchema, type VAT_TREATMENTS } from "../schemas";

type VatTreatment = (typeof VAT_TREATMENTS)[number];

/**
 * VAT rules as dated data (ADR-004, docs/DATABASE.md section 5). A new rule
 * is open-ended and ends the current open rule the day before it starts;
 * history is never rewritten, so a rule may not start on or before the
 * current one's start, nor in or before a closed month (ADR-025). A rule
 * starting in an open month also changes statements still in review there;
 * regenerating them picks it up (phase 6).
 */
export type VatRule = VatRuleRow;

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

/**
 * The PeriodLock port for other modules (ADR-025): is the month of `day`, or
 * any later month, closed? A change from `day` runs forward, so it would
 * rewrite what a later closed month billed. Call it inside the transaction
 * that makes the change. No ActorContext: it is called by services after
 * their own authorize and reveals only whether months are closed
 * (docs/SECURITY.md section 2).
 */
export async function isLockedFrom(tx: Tx, day: string): Promise<boolean> {
  return selectClosedFrom(tx, monthOf(day));
}

/**
 * Installation-work VAT for sales offers (ADR-059), without an actor: sales
 * reaches it only through its VatPolicy port, wired in src/composition.
 */
export async function projectWorkVatRule(
  tx: Tx,
  buildingType: "residential" | "commercial",
  day: string,
): Promise<{ id: string; treatment: VatTreatment; rateBp: number } | undefined> {
  const row = await selectVatRuleOn(tx, buildingType, "project_work", day);
  return row && { id: row.id, treatment: row.treatment as VatTreatment, rateBp: row.rateBp };
}

/** The legal wording of a VAT rule (printed for exempt offers), for the same port. */
export async function vatRuleBasis(db: DbExecutor, ruleId: string): Promise<string | null> {
  return (await selectVatRules(db)).find((r) => r.id === ruleId)?.legalBasis ?? null;
}

export async function listVatRules(db: DbExecutor, ctx: ActorContext): Promise<VatRule[]> {
  authorize(ctx, "billing.read");
  return selectVatRules(db);
}

export async function createVatRule(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createVatRuleSchema>,
): Promise<{ id: string }> {
  authorize(ctx, "billing.vat_rule.write");
  const data = createVatRuleSchema.parse(input);
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      if (await selectClosedFrom(tx, monthOf(data.effectiveFrom))) throw new PeriodLocked();
      const current = await selectOpenVatRule(tx, data.buildingType, data.lineKind);
      if (current) {
        if (data.effectiveFrom <= current.from) throw new Conflict("vat_rule_overlap");
        await endVatRule(tx, current.id, data.effectiveFrom);
      }
      await insertVatRule(tx, {
        id,
        buildingType: data.buildingType,
        lineKind: data.lineKind,
        treatment: data.treatment,
        rateBp: data.rateBp,
        efacturaVatCode: data.efacturaVatCode ?? null,
        legalBasis: data.legalBasis,
        from: data.effectiveFrom,
        createdBy: ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null),
      });
      await recordAudit(tx, ctx, {
        action: "billing.vat_rule.create",
        entityType: "vat_rule",
        entityId: id,
        before: current ? { id: current.id, until: data.effectiveFrom } : null,
        after: { ...data, efacturaVatCode: data.efacturaVatCode ?? null },
      });
    });
  } catch (error) {
    const pg = postgresError(error);
    // A closed rule (not open-ended) can still sit after the new start.
    if (pg?.code === "23P01" && pg.constraint === "vat_rule_no_overlap") {
      throw new Conflict("vat_rule_overlap");
    }
    throw error;
  }
  return { id };
}
