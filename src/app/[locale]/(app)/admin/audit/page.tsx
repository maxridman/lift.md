import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import {
  AUDIT_MODULES,
  auditActors,
  isAuditModule,
  searchAudit,
  searchAuditSchema,
} from "@/modules/audit";
import { AuditScreen } from "@/modules/audit/ui/audit-screen";
import { auditTableDef } from "@/modules/audit/ui/audit-table";
import { currentActor, userNames } from "@/modules/identity";
import { can } from "@/platform/actor";
import { addDays } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { isUuid, newId } from "@/platform/ids";
import { parseTableState, type TableState } from "@/ui";

import { toSearchParams } from "../../register/_lib";

export const dynamic = "force-dynamic";

type AuditSortInput = NonNullable<Parameters<typeof searchAudit>[1]["sort"]>;

/** The URL's filters as the service's input. The filter bar's "Until" is the
 * first day left out, so the service gets the day before. A value the
 * service would refuse (a hand-edited URL) is dropped, not a 500.
 */
function filtersOf(state: TableState, sort: AuditSortInput | undefined) {
  const person = state.filters.actor;
  const modules = state.filters.module;
  const period = state.filters.period;
  const range = period && typeof period === "object" && !Array.isArray(period) ? period : undefined;
  const input = {
    actor:
      typeof person === "string" && (person === "system" || isUuid(person)) ? person : undefined,
    modules: Array.isArray(modules) ? modules.filter(isAuditModule) : undefined,
    from: range?.from,
    to: range?.to ? addDays(range.to, -1) : undefined,
    q: state.q || undefined,
    sort,
    limit: state.pageSize,
    cursor: state.cursor,
  };
  const parsed = searchAuditSchema.safeParse(input);
  return parsed.success ? input : { limit: state.pageSize };
}

/** Codes in the order of their labels, so the log sorts as it reads. */
function byLabel(labels: Record<string, string>, locale: string): string[] {
  return Object.entries(labels)
    .sort(([, a], [, b]) => a.localeCompare(b, locale))
    .map(([code]) => code);
}

/**
 * Administration > Audit (plan audit-log-page): the whole audit log for
 * `audit.read`; without it the page does not exist. Filters come from the URL.
 */
export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "audit.read")) notFound();
  const state = parseTableState(toSearchParams(await searchParams), auditTableDef);
  const db = getDb();
  const [actorIds, t] = await Promise.all([
    auditActors(actor, db),
    getTranslations({ locale, namespace: "audit" }),
  ]);
  const actorNames = await userNames(db, actor, actorIds);
  const users = actorIds
    .map((id) => ({ value: id, label: actorNames.get(id) ?? t("page.formerUser") }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const people = [...users, { value: "system", label: t("system") }];

  const [by] = state.sort;
  const sort = (): AuditSortInput | undefined => {
    if (!by || (by.id === "at" && by.desc)) return undefined; // newest first is the log's own order
    const orders: Record<string, () => string[]> = {
      who: () => users.map((u) => u.value),
      action: () => byLabel(t.raw("actions"), locale),
      entity: () => byLabel(t.raw("entities"), locale),
    };
    return { by: by.id as AuditSortInput["by"], desc: by.desc, order: orders[by.id]?.() ?? [] };
  };
  const result = await searchAudit(actor, filtersOf(state, sort()), db);
  const behalf = result.items.map((r) => r.onBehalfOf).filter((id) => id !== null);
  const names = new Map([
    ...actorNames,
    ...(behalf.length ? await userNames(db, actor, [...new Set(behalf)]) : []),
  ]);
  return (
    <AuditScreen
      modules={AUDIT_MODULES}
      people={people}
      page={{
        items: result.items.map((r) => ({
          id: String(r.id),
          at: r.occurredAt.toISOString(),
          actorType: r.actorType === "user" || r.actorType === "telegram" ? r.actorType : "system",
          by: r.actorId ? (names.get(r.actorId) ?? null) : null,
          onBehalfOf: r.onBehalfOf ? (names.get(r.onBehalfOf) ?? null) : null,
          action: r.action,
          entityType: r.entityType,
          entityId: r.entityId,
          reason: r.reason,
        })),
        nextCursor: result.nextCursor,
      }}
    />
  );
}
