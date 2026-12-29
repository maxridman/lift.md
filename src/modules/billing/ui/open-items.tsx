"use client";

import { Ban, CalendarClock, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatDate } from "@/platform/dates";
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  FilterBar,
  MoneyText,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { ReceivableTypeRow } from "../db/receivables";
import { DEPARTMENTS } from "../db/schema";
import { addReceivableSchema, requestDeferralSchema } from "../schemas";
import type { OpenItem } from "../service/receivables";
import { typeLabel, typeOptions } from "./receivable-type-label";
import { openItemTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Open Items (CRM revision 1, remark 9): every unpaid statement and
 * receivable added by hand, one row each, with its type (a statement's is
 * derived) and filters by type and by issue date. `billing.payment.write`
 * adds and voids receivables; the services check again.
 */
export function OpenItems({
  items,
  truncated = false,
  types,
  clients,
  pickable,
  today,
  canWrite,
  add,
  voidIt,
  canDefer = false,
  defer,
}: {
  items: readonly OpenItem[];
  /** The list stopped at its limit; narrowing the filters shows the rest. */
  truncated?: boolean;
  types: readonly ReceivableTypeRow[];
  /** Client names by id. */
  clients: Record<string, string>;
  /** Clients a receivable can be added for. */
  pickable: readonly { id: string; name: string; idno: string | null }[];
  today: string;
  canWrite: boolean;
  add: Action;
  voidIt: Action;
  /** `billing.deferral.write`: ask for a later due date (ADR-085). */
  canDefer?: boolean;
  defer?: Action;
}) {
  const t = useTranslations("billing.receivables");
  const tt = useTranslations("billing.receivableTypes");
  const locale = useLocale();
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(openItemTableDef, "i");
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<OpenItem | null>(null);
  const [deferring, setDeferring] = useState<OpenItem | null>(null);
  const typeOf = new Map(types.map((x) => [x.id, x]));
  const typeName = (id: string | null) => {
    const type = id ? typeOf.get(id) : undefined;
    return type ? typeLabel(tt, type) : "—";
  };
  const typeFilter = state.filters.type as string | undefined;
  const department = state.filters.department as string | undefined;
  const issued = state.filters.issued as { from: string; to: string | null } | undefined;
  const q = state.q?.trim().toLocaleLowerCase() ?? "";
  const shown = items.filter(
    (i) =>
      (!q ||
        (clients[i.clientId] ?? "").toLocaleLowerCase().includes(q) ||
        (i.label ?? "").toLocaleLowerCase().includes(q)) &&
      (!typeFilter || i.typeId === typeFilter) &&
      (!department || i.department === department) &&
      (!issued ||
        (i.issueDate !== null &&
          i.issueDate >= issued.from &&
          (issued.to === null || i.issueDate <= issued.to))),
  );

  const columns: SortableColumn<OpenItem>[] = [
    {
      id: "item",
      header: t("item"),
      hideable: false,
      card: "title",
      sortValue: (i) => i.label,
      cell: (i) =>
        i.kind === "statement" ? (
          <Link href={`/billing/statements/${i.id}`} className="font-medium underline">
            {t("statementItem", { number: i.label ?? "—" })}
          </Link>
        ) : (
          <span className="font-medium">{i.label}</span>
        ),
    },
    {
      id: "client",
      header: t("client"),
      card: "subtitle",
      sortValue: (i) => clients[i.clientId],
      cell: (i) => clients[i.clientId] ?? "—",
    },
    {
      id: "type",
      header: t("type"),
      sortValue: (i) => typeName(i.typeId),
      cell: (i) => typeName(i.typeId),
    },
    {
      id: "department",
      header: t("department"),
      sortValue: (i) => t(`departments.${i.department}`),
      cell: (i) => t(`departments.${i.department}`),
    },
    {
      id: "issueDate",
      header: t("issueDate"),
      nowrap: true,
      sortValue: (i) => i.issueDate,
      cell: (i) => (i.issueDate ? <DateText value={i.issueDate} /> : "—"),
    },
    {
      id: "dueDate",
      header: t("dueDate"),
      nowrap: true,
      card: "badge",
      sortValue: (i) => i.dueDate,
      cell: (i) => (
        <span className="flex items-center gap-2">
          {i.dueDate ? <DateText value={i.dueDate} /> : "—"}
          {i.overdue ? <Badge tone="danger">{t("overdueBadge")}</Badge> : null}
          {i.originalDue && i.dueDate && i.originalDue !== i.dueDate ? (
            <Badge tone="info">{t("deferredBadge", { date: formatDate(i.originalDue) })}</Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: "outstanding",
      header: t("outstandingItem"),
      align: "end",
      sortValue: (i) => i.outstandingBani,
      cell: (i) => <MoneyText bani={i.outstandingBani} />,
    },
    {
      id: "actions",
      header: t("actions"),
      hideable: false,
      sortable: false,
      cell: (i) => (
        <span className="flex flex-wrap gap-1">
          {canDefer && defer && i.dueDate ? (
            <Button
              data-guide="receivables.defer"
              variant="ghost"
              size="sm"
              iconLeft={<CalendarClock />}
              onClick={() => setDeferring(i)}
            >
              {t("defer")}
            </Button>
          ) : null}
          {canWrite && i.kind === "receivable" && i.paidBani === 0n ? (
            <Button variant="ghost" size="sm" iconLeft={<Ban />} onClick={() => setVoiding(i)}>
              {t("void")}
            </Button>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-card-title text-text">{t("openItems")}</h2>
          <p className="text-secondary text-text-muted">{t("openItemsHint")}</p>
          {truncated ? (
            <p className="text-secondary text-text-muted">
              {t("itemsTruncated", { n: items.length })}
            </p>
          ) : null}
        </div>
        {canWrite ? (
          <Button
            data-guide="receivables.add"
            variant="primary"
            iconLeft={<Plus />}
            onClick={() => setAdding(true)}
          >
            {t("add")}
          </Button>
        ) : null}
      </div>
      <DataTable
        tableId="billing-open-items"
        label={t("openItems")}
        columns={columns}
        rows={shown}
        getRowId={(i) => `${i.kind}:${i.id}`}
        state={state}
        onStateChange={setState}
        status="ready"
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("searchItems")}
            filters={[
              {
                id: "type",
                label: t("type"),
                kind: "single",
                options: typeOptions(tt, types, locale),
              },
              {
                id: "department",
                label: t("department"),
                kind: "single",
                options: DEPARTMENTS.map((d) => ({ value: d, label: t(`departments.${d}`) })),
              },
              {
                id: "issued",
                label: t("issueDate"),
                kind: "dateRange",
                fromLabel: t("from"),
                toLabel: t("to"),
              },
            ]}
          />
        }
        empty={{ title: items.length === 0 ? t("noOpenItems") : t("noItems") }}
      />
      {adding ? (
        <SchemaFormDrawer
          open
          onOpenChange={setAdding}
          formId="add-receivable"
          title={t("add")}
          intro={t("addIntro")}
          schema={addReceivableSchema}
          idempotent
          defaults={{
            clientId: null,
            typeId: null,
            description: "",
            amountBani: null,
            issueDate: today,
            dueDate: today,
          }}
          fields={[
            {
              name: "clientId",
              label: t("client"),
              kind: "search",
              required: true,
              options: pickable.map((c) => ({
                value: c.id,
                label: c.name,
                hint: c.idno ?? undefined,
              })),
            },
            {
              name: "typeId",
              label: t("type"),
              kind: "select",
              required: true,
              options: typeOptions(tt, types, locale),
            },
            { name: "description", label: t("itemDescription"), required: true },
            { name: "amountBani", label: t("amount"), kind: "money", required: true },
            { name: "issueDate", label: t("issueDate"), kind: "date", required: true },
            { name: "dueDate", label: t("dueDate"), kind: "date", required: true },
          ]}
          action={add}
          success={t("added")}
        />
      ) : null}
      {deferring && defer ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setDeferring(null)}
          formId="request-deferral"
          title={t("defer")}
          intro={t("deferIntro", {
            item:
              deferring.kind === "statement"
                ? t("statementItem", { number: deferring.label ?? "—" })
                : (deferring.label ?? "—"),
            due: deferring.dueDate ? formatDate(deferring.dueDate) : "—",
          })}
          schema={requestDeferralSchema}
          defaults={{
            kind: deferring.kind,
            id: deferring.id,
            toDue: null,
            reason: "",
            fileIds: [],
          }}
          fields={[
            { name: "toDue", label: t("newDueDate"), kind: "date", required: true },
            { name: "reason", label: t("deferReason"), kind: "textarea", required: true },
            {
              name: "fileIds",
              label: t("clientRequest"),
              kind: "files",
              upload: {
                purpose: "billing.deferral",
                accept: "image/*,application/pdf",
                maxFiles: 1,
              },
            },
          ]}
          action={defer}
          success={t("deferRequested")}
        />
      ) : null}
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={t("voidTitle")}
        description={t("voidDescription")}
        confirmLabel={t("void")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          const target = voiding;
          if (!target) return;
          await run(() => voidIt({ receivableId: target.id, reason }), t("voided"));
        }}
      />
    </>
  );
}
