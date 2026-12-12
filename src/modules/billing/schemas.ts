import { z } from "zod";

/** Input schemas of the billing module, shared by services, actions and forms. */

export const BUILDING_TYPES = ["commercial", "residential"] as const;
export const LINE_KINDS = ["manual", "service_fee", "spare_part"] as const;
export const VAT_TREATMENTS = ["exempt", "reduced", "standard", "zero"] as const;

export const createVatRuleSchema = z
  .object({
    buildingType: z.enum(BUILDING_TYPES),
    lineKind: z.enum(LINE_KINDS),
    treatment: z.enum(VAT_TREATMENTS),
    /** Basis points: 2000 = 20 %. */
    rateBp: z.number().int().min(0).max(10_000),
    efacturaVatCode: z.string().trim().min(1).max(20).nullish(),
    legalBasis: z.string().trim().min(3).max(300),
    effectiveFrom: z.iso.date(),
  })
  .superRefine((v, issue) => {
    const noRate = v.treatment === "exempt" || v.treatment === "zero";
    if (noRate !== (v.rateBp === 0)) {
      issue.addIssue({ code: "custom", path: ["rateBp"], message: "errors.vatRate" });
    }
  });

/** A billing month as YYYY-MM (Europe/Chisinau calendar). */
export const billingMonthSchema = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

export const generatePeriodSchema = z.object({ month: billingMonthSchema });
