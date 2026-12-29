import { isUuid } from "@/platform/ids";
import { defineTableState } from "@/ui";

/** URL state of Administration > Audit, shared by the server page and the screen. */
export const auditTableDef = defineTableState({
  sortable: ["at", "who", "action", "entity", "reason"],
  defaultSort: [{ id: "at", desc: true }],
  filters: { actor: "single", module: "multi", period: "dateRange" },
  pageSizes: [50, 100, 200],
  defaultPageSize: 50,
});

/** Entity pages an entry can open; anything else shows its type and id only. */
const ENTITY_PAGES: Readonly<Record<string, (id: string) => string>> = {
  user: (id) => `/admin/users/${id}`,
  client: (id) => `/register/clients/${id}`,
  contract: (id) => `/register/contracts/${id}`,
  elevator: (id) => `/register/elevators/${id}`,
  bank_transaction: (id) => `/bank/transactions/${id}`,
  project: (id) => `/projects/${id}`,
  tender: (id) => `/procurement/tenders/${id}`,
};

export function entityHref(entityType: string, entityId: string): string | null {
  const page = Object.hasOwn(ENTITY_PAGES, entityType) ? ENTITY_PAGES[entityType] : undefined;
  return page && isUuid(entityId) ? page(entityId) : null;
}
