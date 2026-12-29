import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getImportBatch, listImportRows } from "@/modules/register";
import { ImportDetailScreen } from "@/modules/register/ui/import-detail-screen";
import { importRowTableDef } from "@/modules/register/ui/table-defs";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { parseTableState } from "@/ui";

import { firstPageOnBadCursor, orNotFound, toSearchParams } from "../../_lib";
import { commitImportAction } from "../actions";

type ImportSort = NonNullable<Parameters<typeof listImportRows>[2]["sort"]>;

export const dynamic = "force-dynamic";

/** One import: status, what changes, and the rows with errors (register.import). */
export default async function ImportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.import")) notFound();
  const db = getDb();
  const batch = await orNotFound(getImportBatch(db, actor, id));
  const state = parseTableState(toSearchParams(await searchParams), importRowTableDef);
  const [by] = state.sort;
  const rows = await firstPageOnBadCursor(
    (cursor) =>
      listImportRows(db, actor, {
        batchId: id,
        onlyErrors: state.filters.only !== "all",
        sort: by && { by: by.id as ImportSort["by"], desc: by.desc },
        cursor,
        limit: state.pageSize,
      }),
    state.cursor,
  );
  return (
    <ImportDetailScreen
      canCommit={can(actor, "register.import")}
      commitAction={commitImportAction}
      rows={rows}
      batch={{
        id: batch.id,
        status: batch.status as never,
        createdAt: batch.createdAt.toISOString(),
        committedAt: batch.committedAt?.toISOString() ?? null,
        errorCount: batch.errorCount,
        failureCode: batch.failureCode,
        summary: batch.summary,
      }}
    />
  );
}
