"use server";

import { assertDirectEdit } from "@/modules/billing";
import { runAction } from "@/modules/identity";
import { setBuildingType, setBuildingTypeSchema } from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * A building's type decides the VAT on its acts. Once an act bills it, the type
 * changes through the act's edits (ADR-114); register can't ask billing, so the
 * check lives here.
 */
export async function setBuildingTypeAction(raw: unknown) {
  return runAction(
    raw,
    setBuildingTypeSchema,
    async (ctx, i) => {
      await assertDirectEdit(getDb(), ctx, { buildingId: i.buildingId });
      return setBuildingType(getDb(), ctx, i);
    },
    { revalidate: ["/[locale]/register"], name: "register.setBuildingType" },
  );
}
