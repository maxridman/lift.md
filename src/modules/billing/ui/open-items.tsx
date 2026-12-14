"use client";

import { Ban, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  DateText,
  FilterBar,
  MoneyText,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { ReceivableTypeRow } from "../db/receivables";
import { addReceivableSchema } from "../schemas";
import type { OpenItem } from "../service/receivables";
import { openItemTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Translate = (key: string) => string;

/** The names migration 0076 seeds; while a built-in type keeps it, it is shown translated. */
const SEEDED: Record<string, string> = {
  maintenance: "Maintenance",
  installation: "Installation",
  project_contract: "Project Contract",
  office: "Office",
  other: "Other",
};

/** A type's name: a built-in one translated until renamed, the rest as typed. */
export function typeLabel(t: Translate, type: Pick<ReceivableTypeRow, "code" | "name">): string {
  return type.code && SEEDED[type.code] === type.name ? t(type.code) : type.name;
}

/** Types as options, sorted alphabetically (Max's UI rule); archived ones left out. */
export function typeOptions(t: Translate, types: readonly ReceivableTypeRow[], locale?: string) {
  return types
    .filter((x) => x.archivedAt === null)
    .map((x) => ({ value: x.id, label: typeLabel(t, x) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, locale));
}

/**
 * Open Items (CRM revision 1, remark 9): every unpaid statement and
 * receivable added by hand, one row each, with its type (a statement's is
 * derived) and filters by type and by issue date. `billing.payment.write`
 * adds and voids receivables; the services check again.
 */
export function OpenItems({
  items,
  types,
  clients,
  pickable,
  today,
  canWrite,
  add,
  voidIt,
}: {
  items: readonly OpenItem[];
  types: readonly ReceivableTypeRow[];
  /** Client names by id. */
  clients: Record<string, string>;
  /** Clients a receivable can be added for. */
  pickable: readonly { id: string; name: string; idno: string | null }[];
  today: string;
  canWrite: boolean;
  add: Action;
  voidIt: Action;
}) {
  const t = useTranslations("billing.receivables");
  const tt = useTranslations("billing.receivableTypes");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(openItemTableDef, "i");
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<OpenItem | null>(null);
  const typeOf = new Map(types.map((x) => [x.id, x]));
  const typeName = (id: string | null) => {
    const type = id ? typeOf.get(id) : undefined;
    return type ? typeLabel(tt, type) : "—";
  };
  const typeFilter = state.filters.type as string | undefined;
  const issued = state.filters.issued as { from: string; to: string | null } | undefined;
  const q = state.q?.trim().toLocaleLowerCase() ?? "";
  const shown = items.filter(
    (i) =>
      (!q ||
        (clients[i.clientId] ?? "").toLocaleLowerCase().includes(q) ||
        (i.label ?? "").toLocaleLowerCase().includes(q)) &&
      (!typeFilter || i.typeId === typeFilter) &&
      (!issued ||
        (i.issueDate !== null &&
          i.issueDate >= issued.from &&
          (issued.to === null || i.issueDate <= issued.to))),
  );

  const columns: DataTableColumn<OpenItem>[] = [
    {
      id: "item",
      header: t("item"),
      hideable: false,
      card: "title",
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
      cell: (i) => clients[i.clientId] ?? "—",
    },
    { id: "type", header: t("type"), cell: (i) => typeName(i.typeId) },
    {
      id: "issueDate",
      header: t("issueDate"),
      nowrap: true,
      cell: (i) => (i.issueDate ? <DateText value={i.issueDate} /> : "—"),
    },
    {
      id: "dueDate",
      header: t("dueDate"),
      nowrap: true,
      card: "badge",
      cell: (i) => (
        <span className="flex items-center gap-2">
          {i.dueDate ? <DateText value={i.dueDate} /> : "—"}
          {i.overdue ? <Badge tone="danger">{t("overdueBadge")}</Badge> : null}
        </span>
      ),
    },
    {
      id: "outstanding",
      header: t("outstandingItem"),
      align: "end",
      cell: (i) => <MoneyText bani={i.outstandingBani} />,
    },
    {
      id: "actions",
      header: t("void"),
      hideable: false,
      cell: (i) =>
        canWrite && i.kind === "receivable" && i.paidBani === 0n ? (
          <Button variant="ghost" size="sm" iconLeft={<Ban />} onClick={() => setVoiding(i)}>
            {t("void")}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-card-title text-text">{t("openItems")}</h2>
          <p className="text-secondary text-text-muted">{t("openItemsHint")}</p>
        </div>
        {canWrite ? (
          <Button variant="primary" iconLeft={<Plus />} onClick={() => setAdding(true)}>
            {t("add")}
          </Button>
        ) : null}
      </div>
      <DataTable
        tableId="billing-open-items"
        label={t("openItems")}
        columns={columns}
        page={{ items: shown, nextCursor: null }}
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
              { id: "type", label: t("type"), kind: "single", options: typeOptions(tt, types) },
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
        empty={{ title: t("noItems") }}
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
              options: typeOptions(tt, types),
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
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={t("voidTitle")}
        description={t("voidDescription")}
        confirmLabel={t("void")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (!voiding) return;
          await run(() => voidIt({ receivableId: voiding.id, reason }), t("voided"));
        }}
      />
    </>
  );
}
