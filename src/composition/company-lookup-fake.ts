import type {
  CompanyLookup,
  RegisterCompanyChange,
  RegisterCompanyDetail,
} from "@/modules/register";
import { authorize } from "@/platform/actor";

/**
 * In-memory `CompanyLookup` for tests (ADR-062): the same permission check as
 * companydir, a substring search on names and an IDNO prefix search.
 */
export function createFakeCompanyLookup(
  companies: readonly RegisterCompanyDetail[] = [],
  changes: readonly RegisterCompanyChange[] = [],
): CompanyLookup & { calls: number } {
  const fake = {
    calls: 0,
    async search(_db: unknown, ctx: Parameters<CompanyLookup["search"]>[1], q: string, limit = 10) {
      authorize(ctx, "companydir.read");
      fake.calls += 1;
      const needle = q.trim().toLowerCase();
      if (needle.length < 2) return [];
      return companies
        .filter((c) =>
          /^\d+$/.test(needle)
            ? (c.idno ?? "").startsWith(needle)
            : c.name.toLowerCase().includes(needle),
        )
        .slice(0, Math.min(limit, 20))
        .map((c) => ({
          idno: c.idno,
          name: c.name,
          legalForm: c.legalForm,
          address: c.address,
          status: c.status,
          registeredOn: c.registeredOn,
          liquidatedOn: c.liquidatedOn,
        }));
    },
    async byIdno(_db: unknown, ctx: Parameters<CompanyLookup["byIdno"]>[1], idno: string) {
      authorize(ctx, "companydir.read");
      fake.calls += 1;
      return companies.find((c) => c.idno === idno) ?? null;
    },
    async changesForIdnos(
      _db: unknown,
      ctx: Parameters<CompanyLookup["changesForIdnos"]>[1],
      idnos: readonly string[],
    ) {
      authorize(ctx, "companydir.read");
      fake.calls += 1;
      const wanted = new Set(idnos);
      return changes.filter((c) => wanted.has(c.idno));
    },
  };
  return fake;
}
