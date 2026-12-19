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

/**
 * The URL's filters as the service's input. The filter bar's "Until" is the
 * first day left out, so the service gets the day before. A value the
 * service would refuse (a hand-edited URL) is dropped, not a 500.
 */
function filtersOf(state: TableState) {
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
    limit: state.pageSize,
    cursor: state.cursor,
  };
  const parsed = searchAuditSchema.safeParse(input);
  return parsed.success ? input : { limit: state.pageSize };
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
  const [result, actorIds, t] = await Promise.all([
    searchAudit(actor, filtersOf(state), db),
    auditActors(actor, db),
    getTranslations({ locale, namespace: "audit" }),
  ]);
  const rowIds = result.items.flatMap((r) => [r.actorId, r.onBehalfOf]).filter((id) => id !== null);
  const names = await userNames(db, actor, [...new Set([...rowIds, ...actorIds])]);
  const people = [
    ...actorIds
      .map((id) => ({ value: id, label: names.get(id) ?? t("page.formerUser") }))
      .sort((a, b) => a.label.localeCompare(b.label, locale)),
    { value: "system", label: t("system") },
  ];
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
