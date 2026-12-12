"use server";

import { periodLock } from "@/composition";
import { runAction } from "@/modules/identity";
import { setMonthlyFee, setMonthlyFeeSchema } from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * Setting a monthly fee lives in the app because it needs billing's month
 * lock, which only composition wires (register may not import billing,
 * ADR-025). The service authorizes register.fee.write, validates and audits.
 */
export async function setMonthlyFeeAction(raw: unknown) {
  return runAction(
    raw,
    setMonthlyFeeSchema,
    (ctx, i, tx) => setMonthlyFee(tx ?? getDb(), ctx, i, { periodLock }),
    {
      revalidate: ["/[locale]/register"],
      name: "register.setMonthlyFee",
      idempotency: { scope: "register.setMonthlyFee" },
    },
  );
}
