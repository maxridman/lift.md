import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { normalizeIban } from "@/platform/iban";
import { normalizeIdno } from "@/platform/idno";

import { selectPayerClients } from "../db/register";

export const findPayersSchema = z.object({
  ibans: z.array(z.string().min(1).max(64)).max(1000).default([]),
  idnos: z.array(z.string().min(1).max(32)).max(1000).default([]),
  contracts: z.array(z.string().min(1).max(30)).max(1000).default([]),
});

/** Per key as given: the ids of the clients it identifies (sorted, unique). */
export interface PayerClients {
  byIban: Record<string, string[]>;
  byIdno: Record<string, string[]>;
  byContract: Record<string, string[]>;
}

function group(
  input: readonly string[],
  rows: { key: string; clientId: string }[],
  norm: (s: string) => string,
) {
  const ids = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = ids.get(r.key) ?? new Set<string>();
    set.add(r.clientId);
    ids.set(r.key, set);
  }
  const out: Record<string, string[]> = {};
  for (const raw of input) {
    const found = ids.get(norm(raw));
    if (found) out[raw] = [...found].sort();
  }
  return out;
}

/**
 * Who a bank payer is (M3 bank matching): clients found by the payer's IBAN,
 * IDNO or a contract number quoted in the purpose. `register.read` is
 * everyone's; a bank line's payer is not shown to people without `bank.read`.
 */
export async function findClientsByPayer(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof findPayersSchema>,
): Promise<PayerClients> {
  authorize(ctx, "register.read");
  const data = findPayersSchema.parse(input);
  const upper = (s: string) => s.trim().toUpperCase();
  const rows = await selectPayerClients(db, {
    ibans: [...new Set(data.ibans.map(normalizeIban))],
    idnos: [...new Set(data.idnos.map(normalizeIdno))].filter((s) => /^\d{13}$/.test(s)),
    contracts: [...new Set(data.contracts.map(upper))],
  });
  return {
    byIban: group(data.ibans, rows.byIban, normalizeIban),
    byIdno: group(data.idnos, rows.byIdno, normalizeIdno),
    byContract: group(data.contracts, rows.byContract, upper),
  };
}
