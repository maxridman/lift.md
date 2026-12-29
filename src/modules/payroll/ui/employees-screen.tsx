"use client";

import { Archive, Banknote, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  buttonVariants,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  type FieldSpec,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { createEmployeeSchema, setBaseSalarySchema, updateEmployeeSchema } from "../schemas";
import { type EmployeeView, groupIban } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/**
 * Payroll employees (M8 phase 7, ADR-061): who is paid, their IBAN, the
 * login linked for installation suggestions, employment dates and the
 * salary in force. Add, edit, archive and "Set Salary" show with
 * payroll.write; the services check again.
 */
export function PayrollEmployeesScreen({
  employees,
  includeArchived,
  users,
  today,
  canWrite,
  create,
  update,
  archive,
  setSalary,
}: {
  employees: EmployeeView[];
  includeArchived: boolean;
  /** Logins that can be linked (installation task workers); empty hides the field. */
  users: { id: string; name: string }[];
  /** "YYYY-MM-DD", the default start of a new salary. */
  today: string;
  canWrite: boolean;
  create: Action;
  update: Action;
  archive: Action;
  setSalary: Action;
}) {
  const t = useTranslations("payroll.employees");
  const tp = useTranslations("payroll");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [editing, setEditing] = useState<EmployeeView | "new" | null>(null);
  const [salaryFor, setSalaryFor] = useState<EmployeeView | null>(null);
  const [archiving, setArchiving] = useState<EmployeeView | null>(null);
  const userNames = new Map(users.map((u) => [u.id, u.name]));

  const columns: SortableColumn<EmployeeView>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (e) => e.name,
      cell: (e) => <span className="font-medium">{e.name}</span>,
    },
    {
      id: "position",
      header: t("position"),
      card: "subtitle",
      sortValue: (e) => e.position,
      cell: (e) => e.position ?? "",
    },
    {
      id: "iban",
      header: t("iban"),
      nowrap: true,
      sortValue: (e) => e.iban,
      cell: (e) =>
        e.iban ? (
          <span className="numeric">{groupIban(e.iban)}</span>
        ) : (
          <Badge tone="warning">{tp("warnings.NO_IBAN")}</Badge>
        ),
    },
    {
      id: "salary",
      header: t("salary"),
      align: "end",
      nowrap: true,
      sortValue: (e) => e.salary?.amountBani,
      cell: (e) =>
        e.salary ? (
          <span className="flex flex-col items-end">
            <MoneyText bani={e.salary.amountBani} />
            <span className="text-secondary text-text-muted">
              {t("salaryFrom")} <DateText value={e.salary.from} />
            </span>
          </span>
        ) : (
          <Badge tone="warning">{tp("warnings.NO_BASE_SALARY")}</Badge>
        ),
    },
    {
      id: "employed",
      header: t("employed"),
      nowrap: true,
      sortValue: (e) => e.employedFrom,
      cell: (e) => (
        <span>
          <DateText value={e.employedFrom} /> –{" "}
          {e.employedTo ? <DateText value={e.employedTo} /> : ""}
        </span>
      ),
    },
    {
      id: "user",
      header: t("user"),
      sortValue: (e) => (e.userId ? (userNames.get(e.userId) ?? t("linked")) : null),
      cell: (e) => (e.userId ? (userNames.get(e.userId) ?? t("linked")) : ""),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (e) =>
        t(
          e.archived
            ? "archived"
            : e.employedTo !== null && e.employedTo < today
              ? "left"
              : "active",
        ),
      cell: (e) =>
        e.archived ? (
          <Badge tone="neutral">{t("archived")}</Badge>
        ) : e.employedTo !== null && e.employedTo < today ? (
          <Badge tone="neutral">{t("left")}</Badge>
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
            cell: (e: EmployeeView) =>
              e.archived ? null : (
                <span className="flex flex-wrap justify-end gap-1">
                  <Button
                    data-guide="employees.edit"
                    size="sm"
                    variant="ghost"
                    iconLeft={<Pencil />}
                    aria-label={t("editOne", { name: e.name })}
                    onClick={() => setEditing(e)}
                  >
                    {t("edit")}
                  </Button>
                  <Button
                    data-guide="employees.salary"
                    size="sm"
                    variant="ghost"
                    iconLeft={<Banknote />}
                    aria-label={t("setSalaryOne", { name: e.name })}
                    onClick={() => setSalaryFor(e)}
                  >
                    {t("setSalary")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconLeft={<Archive />}
                    aria-label={t("archiveOne", { name: e.name })}
                    onClick={() => setArchiving(e)}
                  >
                    {t("archive")}
                  </Button>
                </span>
              ),
          },
        ]
      : []),
  ];

  const fields: FieldSpec[] = [
    { name: "name", label: t("name"), required: true },
    { name: "position", label: t("position") },
    { name: "iban", label: t("iban"), hint: t("ibanHint") },
    ...(users.length > 0
      ? [
          {
            name: "userId",
            label: t("user"),
            kind: "select" as const,
            hint: t("userHint"),
            options: [
              { value: "", label: t("noUser") },
              ...users.map((u) => ({ value: u.id, label: u.name })),
            ],
          },
        ]
      : []),
    { name: "employedFrom", label: t("employedFrom"), kind: "date", required: true },
    { name: "employedTo", label: t("employedTo"), kind: "date", hint: t("employedToHint") },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupPayroll") }, { label: t("title") }]}
        actions={
          <>
            <Link
              href={includeArchived ? "/payroll/employees" : "/payroll/employees?archived=1"}
              className={buttonVariants({ variant: "secondary" })}
            >
              {includeArchived ? t("hideArchived") : t("showArchived")}
            </Link>
            {canWrite ? (
              <Button
                data-guide="employees.new"
                variant="primary"
                iconLeft={<Plus />}
                onClick={() => setEditing("new")}
              >
                {t("new")}
              </Button>
            ) : null}
          </>
        }
      />
      <DataTable
        tableId="payroll-employees"
        label={t("title")}
        columns={columns}
        rows={employees}
        getRowId={(e) => e.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty"), description: canWrite ? t("emptyHint") : undefined }}
      />
      {editing === "new" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="payroll-employee-new"
          title={t("new")}
          intro={t("newIntro")}
          schema={createEmployeeSchema}
          idempotent
          defaults={{
            name: "",
            position: "",
            iban: "",
            userId: "",
            employedFrom: today,
            employedTo: null,
          }}
          fields={fields}
          action={create}
          success={t("created")}
        />
      ) : editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="payroll-employee-edit"
          title={t("editTitle", { name: editing.name })}
          schema={updateEmployeeSchema}
          defaults={{
            id: editing.id,
            version: editing.version,
            name: editing.name,
            position: editing.position ?? "",
            iban: editing.iban ?? "",
            userId: editing.userId ?? "",
            employedFrom: editing.employedFrom,
            employedTo: editing.employedTo,
          }}
          fields={
            editing.userId && !userNames.has(editing.userId)
              ? // A linked login outside the list (e.g. no longer a task worker) stays as it is.
                fields.filter((f) => f.name !== "userId")
              : fields
          }
          action={update}
          success={t("saved")}
        />
      ) : null}
      {salaryFor ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setSalaryFor(null)}
          formId="payroll-salary"
          title={t("salaryTitle", { name: salaryFor.name })}
          intro={t("salaryIntro")}
          schema={setBaseSalarySchema}
          defaults={{ employeeId: salaryFor.id, amountBani: null, from: today }}
          fields={[
            { name: "amountBani", label: t("salaryAmount"), kind: "money", required: true },
            { name: "from", label: t("salaryFromLabel"), kind: "date", required: true },
          ]}
          action={setSalary}
          success={t("salarySaved")}
        />
      ) : null}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        tone="danger"
        title={archiving ? t("archiveTitle", { name: archiving.name }) : ""}
        description={t("archiveDescription")}
        confirmLabel={t("archive")}
        onConfirm={async () => {
          if (!archiving) return;
          await run(() => archive({ id: archiving.id }), t("archivedDone"));
          setArchiving(null);
        }}
      />
    </>
  );
}
