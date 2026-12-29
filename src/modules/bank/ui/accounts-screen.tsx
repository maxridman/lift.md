"use client";

import { Archive, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  defineTableState,
  PageHeader,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { createBankAccountSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** What the screen shows of an own account (serializable). */
export interface BankAccountView {
  id: string;
  iban: string;
  label: string;
  bankBic: string | null;
  archived: boolean;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/** "MD24 AG00 0225 ..." for reading; stored without spaces. */
export function groupIban(iban: string): string {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * lift.md's own bank accounts (M3 phase 1, ADR-057): statements are imported
 * only for these. Add and archive show only with bank.settings.write; the
 * service checks again.
 */
export function BankAccountsScreen({
  accounts,
  canWrite,
  create,
  archive,
}: {
  accounts: BankAccountView[];
  canWrite: boolean;
  create: Action;
  archive: Action;
}) {
  const t = useTranslations("bank.accounts");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [open, setOpen] = useState(false);
  const [archiving, setArchiving] = useState<BankAccountView | null>(null);

  const columns: SortableColumn<BankAccountView>[] = [
    {
      id: "label",
      header: t("label"),
      card: "title",
      hideable: false,
      sortValue: (a) => a.label,
      cell: (a) => <span className="font-medium">{a.label}</span>,
    },
    {
      id: "iban",
      header: t("iban"),
      card: "subtitle",
      nowrap: true,
      sortValue: (a) => a.iban,
      cell: (a) => <span className="numeric">{groupIban(a.iban)}</span>,
    },
    { id: "bic", header: t("bic"), sortValue: (a) => a.bankBic, cell: (a) => a.bankBic ?? "" },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (a) => t(a.archived ? "archived" : "active"),
      cell: (a) =>
        a.archived ? (
          <Badge tone="neutral">{t("archived")}</Badge>
        ) : (
          <Badge tone="success">{t("active")}</Badge>
        ),
    },
    ...(canWrite
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (a: BankAccountView) =>
              a.archived ? null : (
                <Button
                  data-guide="bank-accounts.archive"
                  size="sm"
                  variant="ghost"
                  iconLeft={<Archive />}
                  onClick={() => setArchiving(a)}
                >
                  {t("archive")}
                </Button>
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBank") }, { label: t("title") }]}
        actions={
          canWrite ? (
            <Button
              data-guide="bank-accounts.new"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setOpen(true)}
            >
              {t("new")}
            </Button>
          ) : null
        }
      />
      <DataTable
        tableId="bank-accounts"
        label={t("title")}
        columns={columns}
        rows={accounts}
        getRowId={(a) => a.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="bank-account"
          title={t("new")}
          intro={t("newIntro")}
          schema={createBankAccountSchema}
          defaults={{}}
          fields={[
            { name: "label", label: t("label"), required: true },
            { name: "iban", label: t("iban"), required: true },
            { name: "bankBic", label: t("bic") },
          ]}
          action={create}
          success={t("created")}
        />
      ) : null}
      <ConfirmDialog
        guideId="bank-accounts.archive-yes"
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
