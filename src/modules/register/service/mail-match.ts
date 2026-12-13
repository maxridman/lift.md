import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { selectClientEmails } from "../db/register";

export interface ClientAddressMatch {
  clientId: string;
  match: "exact" | "domain";
}

/** One `@`, something on both sides: the same rule as `split_part(email, '@', 2)` in SQL. */
const VALID_ADDRESS = /^[^@\s]+@[^@\s]+$/;
const MAX_ADDRESSES = 500;
const domainOf = (address: string) => address.slice(address.indexOf("@") + 1);

/**
 * Which clients each email address points to (M9 mail matching, ADR-065):
 * `exact` when it is the client's or an active contact's email, `domain` when
 * only the domain is shared and the domain is not a public mail provider.
 * Addresses with no match are left out. Archived clients and contacts never match.
 */
export async function matchClientsByAddress(
  db: DbExecutor,
  ctx: ActorContext,
  input: { addresses: readonly string[]; publicDomains: ReadonlySet<string> },
): Promise<Record<string, ClientAddressMatch[]>> {
  authorize(ctx, "register.read");
  // Addresses come from mail headers: malformed ones are skipped, not fatal.
  const addresses = [
    ...new Set(
      input.addresses
        .map((a) => a.trim().toLowerCase())
        .filter((a) => VALID_ADDRESS.test(a) && a.length <= 320),
    ),
  ].slice(0, MAX_ADDRESSES);
  const publicDomains = new Set([...input.publicDomains].map((d) => d.toLowerCase()));
  const domains = [...new Set(addresses.map(domainOf))].filter((d) => !publicDomains.has(d));
  const rows = await selectClientEmails(db, { addresses, domains });

  const byEmail = new Map<string, Set<string>>();
  const byDomain = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!VALID_ADDRESS.test(r.email)) continue;
    byEmail.set(r.email, (byEmail.get(r.email) ?? new Set()).add(r.clientId));
    const d = domainOf(r.email);
    byDomain.set(d, (byDomain.get(d) ?? new Set()).add(r.clientId));
  }

  const out: Record<string, ClientAddressMatch[]> = {};
  for (const address of addresses) {
    const exact = byEmail.get(address) ?? new Set<string>();
    const domain = publicDomains.has(domainOf(address))
      ? []
      : [...(byDomain.get(domainOf(address)) ?? [])].filter((id) => !exact.has(id));
    const matches = [
      ...[...exact].sort().map((clientId) => ({ clientId, match: "exact" as const })),
      ...domain.sort().map((clientId) => ({ clientId, match: "domain" as const })),
    ];
    if (matches.length) out[address] = matches;
  }
  return out;
}
