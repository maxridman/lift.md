"use client";

import { Archive } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  PageHeader,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { groupIban } from "./accounts-screen";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** A seeded category, named in the reader's language (serializable). */
export interface CategoryView {
  id: string;
  name: string;
  appliesTo: "debit" | "credit" | "both";
  archived: boolean;
}

/** An active "remember for this counterparty" rule (serializable). */
export interface RuleView {
  id: string;
  category: string;
  counterpartyIban: string | null;
  counterpartyIdno: string | null;
  purposeContains: string | null;
  createdAt: string;
}

const rulesDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});
const categoriesDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/**
 * Bank categories and the rules that suggest them (M3 phase 8). Rules come
 * from "remember for this counterparty" on a line; archiving one stops its
 * suggestions. Archive shows only with bank.settings.write; the service
 * checks again.
 */
export function BankCategoriesScreen({
  categories,
  rules,
  canWrite,
  archive,
}: {
  categories: CategoryView[];
  rules: RuleView[];
  canWrite: boolean;
  archive: Action;
}) {
  const t = useTranslations("bank.categories");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [ruleState, setRuleState] = useTableUrlState(rulesDef, "r");
  const [catState, setCatState] = useTableUrlState(categoriesDef, "c");
  const [archiving, setArchiving] = useState<RuleView | null>(null);

  const ruleColumns: SortableColumn<RuleView>[] = [
    {
      id: "category",
      header: t("category"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.category,
      cell: (r) => <span className="font-medium">{r.category}</span>,
    },
    {
      id: "matcher",
      header: t("matcher"),
      card: "subtitle",
      sortValue: (r) => r.counterpartyIban ?? r.counterpartyIdno ?? r.purposeContains,
      cell: (r) =>
        r.counterpartyIban !== null ? (
          <span className="numeric">{groupIban(r.counterpartyIban)}</span>
        ) : r.counterpartyIdno !== null ? (
          t("byIdno", { idno: r.counterpartyIdno })
        ) : (
          t("byText", { text: r.purposeContains ?? "" })
        ),
    },
    {
      id: "created",
      header: t("created"),
      nowrap: true,
      sortValue: (r) => r.createdAt,
      cell: (r) => <DateText value={r.createdAt} />,
    },
    ...(canWrite
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (r: RuleView) => (
              <Button
                data-guide="bank-rules.archive"
                size="sm"
                variant="ghost"
                iconLeft={<Archive />}
                aria-label={t("archiveRule", { category: r.category })}
                onClick={() => setArchiving(r)}
              >
                {t("archive")}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const categoryColumns: SortableColumn<CategoryView>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (c) => c.name,
      cell: (c) => <span className="font-medium">{c.name}</span>,
    },
    {
      id: "appliesTo",
      header: t("appliesTo"),
      sortValue: (c) => t(`applies.${c.appliesTo}`),
      cell: (c) => t(`applies.${c.appliesTo}`),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (c) => t(c.archived ? "archived" : "active"),
      cell: (c) =>
        c.archived ? (
          <Badge tone="neutral">{t("archived")}</Badge>
        ) : (
          <Badge tone="success">{t("active")}</Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBank") }, { label: t("title") }]}
      />
      <div className="flex flex-col gap-6">
        <Card title={t("rulesTitle")} description={t("rulesHint")}>
          <DataTable
            tableId="bank-rules"
            label={t("rulesTitle")}
            columns={ruleColumns}
            rows={rules}
            getRowId={(r) => r.id}
            state={ruleState}
            onStateChange={setRuleState}
            status="ready"
            empty={{ title: t("noRules"), description: t("noRulesHint") }}
          />
        </Card>
        <Card title={t("categoriesTitle")}>
          <DataTable
            tableId="bank-categories"
            label={t("categoriesTitle")}
            columns={categoryColumns}
            rows={categories}
            getRowId={(c) => c.id}
            state={catState}
            onStateChange={setCatState}
            status="ready"
            empty={{ title: t("noCategories") }}
          />
        </Card>
      </div>
      <ConfirmDialog
        guideId="bank-rules.archive-yes"
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t("archiveTitle")}
        description={t("archiveDescription")}
        confirmLabel={t("archive")}
        tone="danger"
        onConfirm={async () => {
          if (!archiving) return;
          await run(() => archive({ id: archiving.id }), t("archivedDone"));
          setArchiving(null);
        }}
      />
    </>
  );
}
