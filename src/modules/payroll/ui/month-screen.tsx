"use client";

import {
  Ban,
  BadgeCheck,
  Download,
  HandCoins,
  LockOpen,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatMonth, type UiLocale } from "@/platform/dates";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  KpiCard,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { PayrollWarning } from "../engine/compute";
import { WITHHOLDING_SUBKINDS } from "../engine/model";
import { addLineSchema, creditSchema } from "../schemas";
import {
  groupIban,
  type InstallationSuggestionRow,
  type PayrollCreditRow,
  type PayrollEmployeeRow,
  type PayrollLineRow,
  type PayrollMonthScreenView,
} from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** The kinds entered by hand; base and bonus come from "Calculate". */
const MANUAL_KINDS = ["leave", "addition", "deduction", "withholding"] as const;

const plainTable = () =>
  defineTableState({
    defaultSort: [],
    filters: {},
    pageSizes: [1000],
    defaultPageSize: 1000,
  });
const employeesDef = plainTable();
const linesDef = plainTable();
const suggestionsDef = plainTable();
const creditsDef = plainTable();

export interface PayrollMonthActions {
  generate: Action;
  addLine: Action;
  voidLine: Action;
  credit: Action;
  removeCredit: Action;
  approve: Action;
  reopen: Action;
  markPaid: Action;
}

/**
 * One payroll month (M8 phase 7, ADR-061): status, what blocks approval,
 * each employee's totals, the lines with void for manual ones, installation
 * credits, and the workflow buttons. Changes show with payroll.write, the
 * approve, reopen and paid steps with payroll.approve; each step sends the
 * month version the user saw. The services check everything again.
 */
export function PayrollMonthScreen({
  view,
  employees,
  suggestions,
  canWrite,
  canApprove,
  exportHref,
  actions,
}: {
  view: PayrollMonthScreenView;
  /** Active employees, for "Add Line" and crediting someone not suggested. */
  employees: { id: string; name: string }[];
  /** Installations completed in the month; undefined without payroll.write and projects.read. */
  suggestions?: InstallationSuggestionRow[];
  canWrite: boolean;
  canApprove: boolean;
  /** The XLSX export, for an approved or paid month. */
  exportHref?: string;
  actions: PayrollMonthActions;
}) {
  const t = useTranslations("payroll");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [step, setStep] = useState<"approve" | "reopen" | "paid" | null>(null);
  const [empState, setEmpState] = useTableUrlState(employeesDef, "e");
  const [lineState, setLineState] = useTableUrlState(linesDef, "l");
  const [voiding, setVoiding] = useState<PayrollLineRow | null>(null);

  const monthName = formatMonth(view.month, locale);
  const first = `${view.month}-01`;
  const draft = view.status === null || view.status === "draft";
  const editable = draft && canWrite;
  const generated = view.generatedAt !== null;
  const missingIban = view.employees.some((e) => e.warnings.includes("NO_IBAN"));
  const approveBlocked = !generated || view.stale || view.blocking || missingIban;

  const onGenerate = async () => {
    setBusy(true);
    try {
      await run(() => actions.generate({ month: first }), t("month.generated"));
    } catch {
      // The runner already showed the problem.
    } finally {
      setBusy(false);
    }
  };

  const money = (key: keyof PayrollEmployeeRow, header: string) => ({
    id: key,
    header,
    align: "end" as const,
    nowrap: true,
    sortValue: (e: PayrollEmployeeRow) => e[key] as bigint,
    cell: (e: PayrollEmployeeRow) => <MoneyText bani={e[key] as bigint} toneNegative />,
  });

  const employeeColumns: SortableColumn<PayrollEmployeeRow>[] = [
    {
      id: "name",
      header: t("month.employee"),
      card: "title",
      hideable: false,
      sortValue: (e) => e.name,
      cell: (e) => <span className="font-medium">{e.name}</span>,
    },
    {
      id: "iban",
      header: t("employees.iban"),
      card: "subtitle",
      nowrap: true,
      sortValue: (e) => e.iban,
      cell: (e) => (e.iban ? <span className="numeric">{groupIban(e.iban)}</span> : "—"),
    },
    money("baseBani", t("columns.base")),
    money("bonusBani", t("columns.bonus")),
    money("leaveBani", t("columns.leave")),
    money("additionsBani", t("columns.additions")),
    money("deductionsBani", t("columns.deductions")),
    money("grossBani", t("columns.gross")),
    money("withholdingsBani", t("columns.withholdings")),
    money("netBani", t("columns.net")),
    {
      id: "warnings",
      header: t("month.warnings"),
      card: "badge",
      sortValue: (e) => e.warnings.map((w) => t(`warnings.${w}`)).join(" "),
      cell: (e) =>
        e.warnings.length === 0 ? null : (
          <span className="flex flex-wrap gap-1">
            {e.warnings.map((w) => (
              <Badge key={w} tone={warningTone(w)}>
                {t(`warnings.${w}`)}
              </Badge>
            ))}
          </span>
        ),
    },
  ];

  const lineColumns: SortableColumn<PayrollLineRow>[] = [
    {
      id: "employee",
      header: t("month.employee"),
      card: "title",
      hideable: false,
      sortValue: (l) => l.employeeName,
      cell: (l) => (
        <span className={l.voided ? "text-text-subtle line-through" : "font-medium"}>
          {l.employeeName}
        </span>
      ),
    },
    {
      id: "kind",
      header: t("lines.kind"),
      card: "subtitle",
      sortValue: (l) =>
        l.subkind ? `${t(`kinds.${l.kind}`)}: ${t(`subkinds.${l.subkind}`)}` : t(`kinds.${l.kind}`),
      cell: (l) =>
        l.subkind ? `${t(`kinds.${l.kind}`)}: ${t(`subkinds.${l.subkind}`)}` : t(`kinds.${l.kind}`),
    },
    {
      id: "amount",
      header: t("lines.amount"),
      align: "end",
      nowrap: true,
      sortValue: (l) => l.amountBani,
      cell: (l) => <MoneyText bani={l.amountBani} />,
    },
    {
      id: "quantity",
      header: t("lines.quantity"),
      align: "end",
      sortValue: (l) => (l.days !== null ? Number(l.days) : l.kind === "bonus" ? l.quantity : null),
      cell: (l) =>
        l.days !== null ? (
          <span className="numeric">{t("lines.days", { days: Number(l.days) })}</span>
        ) : l.quantity !== null && l.kind === "bonus" ? (
          <span className="numeric">{t("lines.installations", { count: l.quantity })}</span>
        ) : (
          ""
        ),
    },
    {
      id: "note",
      header: t("lines.note"),
      sortValue: (l) => (l.voided ? l.voidReason : l.note),
      cell: (l) => (l.voided ? t("lines.voidedBecause", { reason: l.voidReason ?? "" }) : l.note),
    },
    {
      id: "state",
      header: t("lines.state"),
      card: "badge",
      sortValue: (l) =>
        t(l.voided ? "lines.voided" : l.computed ? "lines.computed" : "lines.manual"),
      cell: (l) =>
        l.voided ? (
          <Badge tone="neutral">{t("lines.voided")}</Badge>
        ) : l.computed ? (
          <Badge tone="info">{t("lines.computed")}</Badge>
        ) : (
          <Badge tone="primary">{t("lines.manual")}</Badge>
        ),
    },
    ...(editable
      ? [
          {
            id: "actions",
            header: t("lines.actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (l: PayrollLineRow) =>
              l.computed || l.voided ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Ban />}
                  aria-label={t("lines.voidOne", { employee: l.employeeName })}
                  onClick={() => setVoiding(l)}
                >
                  {t("lines.void")}
                </Button>
              ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("month.title", { month: monthName })}
        description={t("month.description")}
        breadcrumbs={[
          { label: tn("groupPayroll") },
          { label: t("months.title"), href: "/payroll" },
          { label: monthName },
        ]}
        status={
          view.status ? (
            <StatusBadge domain="payrollMonth" status={view.status} />
          ) : (
            <Badge tone="neutral">{t("month.notStarted")}</Badge>
          )
        }
        meta={
          view.generatedAt ? (
            <span>
              {t("month.lastGenerated")} <DateText value={view.generatedAt} format="datetime" />
            </span>
          ) : null
        }
        actions={
          <>
            {exportHref && (view.status === "approved" || view.status === "paid") ? (
              <a href={exportHref} download className={buttonVariants({ variant: "secondary" })}>
                <Download aria-hidden className="size-4" />
                {t("month.export")}
              </a>
            ) : null}
            {editable ? (
              <>
                <Button
                  data-guide="payroll.line-add"
                  variant="secondary"
                  iconLeft={<Plus />}
                  onClick={() => setAdding(true)}
                >
                  {t("lines.add")}
                </Button>
                <Button
                  data-guide="payroll.calculate"
                  variant={generated && !view.stale ? "secondary" : "primary"}
                  iconLeft={<RefreshCw />}
                  loading={busy}
                  onClick={onGenerate}
                >
                  {generated ? t("month.regenerate") : t("month.generate")}
                </Button>
              </>
            ) : null}
            {canApprove && draft && generated ? (
              <Button
                data-guide="payroll.approve"
                variant="primary"
                iconLeft={<BadgeCheck />}
                disabled={approveBlocked}
                title={approveBlocked ? t("month.approveBlocked") : undefined}
                onClick={() => setStep("approve")}
              >
                {t("month.approve")}
              </Button>
            ) : null}
            {canApprove && view.status === "approved" ? (
              <>
                <Button
                  data-guide="payroll.reopen"
                  variant="secondary"
                  iconLeft={<LockOpen />}
                  onClick={() => setStep("reopen")}
                >
                  {t("month.reopen")}
                </Button>
                <Button variant="primary" iconLeft={<HandCoins />} onClick={() => setStep("paid")}>
                  {t("month.markPaid")}
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-section">
        {draft && !generated ? (
          <Alert tone="info" title={t("month.notGenerated")}>
            {t("month.notGeneratedHint")}
          </Alert>
        ) : null}
        {draft && view.stale ? (
          <Alert tone="warning" title={t("month.stale")}>
            {t("month.staleHint")}
          </Alert>
        ) : null}
        {draft && view.blocking ? (
          <Alert tone="danger" title={t("month.blocking")}>
            {t("month.blockingHint")}
          </Alert>
        ) : null}
        {draft && missingIban ? (
          <Alert tone="warning" title={t("month.missingIban")}>
            {t("month.missingIbanHint")}
          </Alert>
        ) : null}
        {view.status === "approved" ? (
          <Alert tone="info" title={t("month.approvedNote")}>
            {view.approvedAt ? (
              <>
                {t("month.approvedAt")} <DateText value={view.approvedAt} format="datetime" />
              </>
            ) : null}
          </Alert>
        ) : null}
        {view.status === "paid" ? (
          <Alert tone="success" title={t("month.paidNote")}>
            {view.paidAt ? (
              <>
                {t("month.paidAt")} <DateText value={view.paidAt} format="datetime" />
              </>
            ) : null}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label={t("month.kpiEmployees")} value={String(view.employees.length)} />
          <KpiCard label={t("columns.gross")} value={<MoneyText bani={view.totals.grossBani} />} />
          <KpiCard
            label={t("columns.withholdings")}
            value={<MoneyText bani={view.totals.withholdingsBani} />}
          />
          <KpiCard
            label={t("columns.net")}
            value={<MoneyText bani={view.totals.netBani} toneNegative />}
          />
        </div>

        <Card title={t("month.employeesTitle")} padding="none">
          <DataTable
            tableId="payroll-employees-month"
            label={t("month.employeesTitle")}
            columns={employeeColumns}
            rows={view.employees}
            getRowId={(e) => e.employeeId}
            state={empState}
            onStateChange={setEmpState}
            status="ready"
            empty={{ title: t("month.noEmployees"), description: t("month.noEmployeesHint") }}
          />
        </Card>

        <Card title={t("lines.title")} padding="none">
          <DataTable
            tableId="payroll-lines"
            label={t("lines.title")}
            columns={lineColumns}
            rows={view.lines}
            getRowId={(l) => l.id}
            state={lineState}
            onStateChange={setLineState}
            status="ready"
            empty={{ title: t("lines.empty") }}
          />
        </Card>

        <CreditsCard
          month={first}
          credits={view.credits}
          suggestions={suggestions}
          employees={employees}
          editable={editable}
          credit={actions.credit}
          removeCredit={actions.removeCredit}
        />
      </div>

      {adding ? (
        <SchemaFormDrawer
          open
          onOpenChange={setAdding}
          formId="payroll-line"
          title={t("lines.add")}
          intro={t("lines.addIntro")}
          schema={addLineSchema}
          idempotent
          defaults={{
            month: first,
            employeeId: employees[0]?.id ?? "",
            kind: "leave",
            subkind: "income_tax",
            amountBani: null,
            days: null,
            note: "",
          }}
          fields={[
            {
              name: "employeeId",
              label: t("month.employee"),
              kind: "select",
              required: true,
              options: employees.map((e) => ({ value: e.id, label: e.name })),
            },
            {
              name: "kind",
              label: t("lines.kind"),
              kind: "select",
              required: true,
              options: MANUAL_KINDS.map((k) => ({
                value: k,
                label: t(`kinds.${k}`),
                hint: t(`kindHints.${k}`),
              })),
            },
            {
              name: "subkind",
              label: t("lines.subkind"),
              kind: "select",
              required: true,
              options: WITHHOLDING_SUBKINDS.map((s) => ({ value: s, label: t(`subkinds.${s}`) })),
              when: (v) => v.kind === "withholding",
            },
            { name: "amountBani", label: t("lines.amount"), kind: "money", required: true },
            {
              name: "days",
              label: t("lines.daysLabel"),
              kind: "int",
              hint: t("lines.daysHint"),
              when: (v) => v.kind === "leave",
            },
            { name: "note", label: t("lines.note"), kind: "textarea" },
          ]}
          action={actions.addLine}
          success={t("lines.added")}
        />
      ) : null}

      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        tone="danger"
        title={t("lines.voidTitle")}
        description={t("lines.voidDescription")}
        confirmLabel={t("lines.void")}
        requireReason
        onConfirm={async (reason) => {
          if (!voiding) return;
          await run(() => actions.voidLine({ id: voiding.id, reason }), t("lines.voidedDone"));
          setVoiding(null);
        }}
      />
      <ConfirmDialog
        guideId="payroll.approve-yes"
        open={step === "approve"}
        onOpenChange={(o) => !o && setStep(null)}
        title={t("month.approveTitle", { month: monthName })}
        description={t("month.approveDescription")}
        confirmLabel={t("month.approve")}
        onConfirm={async () => {
          await run(
            () => actions.approve({ month: first, version: view.version }),
            t("month.approved"),
          );
          setStep(null);
        }}
      />
      <ConfirmDialog
        guideId="payroll.reopen-yes"
        open={step === "reopen"}
        onOpenChange={(o) => !o && setStep(null)}
        tone="danger"
        title={t("month.reopenTitle", { month: monthName })}
        description={t("month.reopenDescription")}
        confirmLabel={t("month.reopen")}
        requireReason
        onConfirm={async (reason) => {
          await run(
            () => actions.reopen({ month: first, version: view.version, reason }),
            t("month.reopened"),
          );
          setStep(null);
        }}
      />
      <ConfirmDialog
        open={step === "paid"}
        onOpenChange={(o) => !o && setStep(null)}
        title={t("month.paidTitle", { month: monthName })}
        description={t("month.paidDescription")}
        confirmLabel={t("month.markPaid")}
        onConfirm={async () => {
          await run(
            () => actions.markPaid({ month: first, version: view.version }),
            t("month.markedPaid"),
          );
          setStep(null);
        }}
      />
    </>
  );
}

function warningTone(w: PayrollWarning): "danger" | "warning" {
  return w === "NEGATIVE_NET" ? "danger" : "warning";
}

/**
 * Installation credits: installations completed in the month with "Credit"
 * per suggested employee (from the installation tasks' assignees), crediting
 * someone else, and the month's credits with remove.
 */
function CreditsCard({
  month,
  credits,
  suggestions,
  employees,
  editable,
  credit,
  removeCredit,
}: {
  month: string;
  credits: PayrollCreditRow[];
  suggestions?: InstallationSuggestionRow[];
  employees: { id: string; name: string }[];
  editable: boolean;
  credit: Action;
  removeCredit: Action;
}) {
  const t = useTranslations("payroll.credits");
  const run = useActionRunner();
  const [sugState, setSugState] = useTableUrlState(suggestionsDef, "s");
  const [creditState, setCreditState] = useTableUrlState(creditsDef, "c");
  const [other, setOther] = useState<InstallationSuggestionRow | null>(null);
  const [removing, setRemoving] = useState<PayrollCreditRow | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const projects = new Map((suggestions ?? []).map((s) => [s.projectId, s]));

  const give = async (projectId: string, employeeId: string, name: string) => {
    setPending(`${projectId}:${employeeId}`);
    try {
      await run(() => credit({ month, projectId, employeeId }), t("credited", { name }));
    } catch {
      // The runner already showed the problem.
    } finally {
      setPending(null);
    }
  };

  const suggestionColumns: SortableColumn<InstallationSuggestionRow>[] = [
    {
      id: "project",
      header: t("project"),
      card: "title",
      hideable: false,
      sortValue: (s) => s.number,
      cell: (s) => (
        <span>
          <span className="font-medium numeric">{s.number}</span> {s.title}
        </span>
      ),
    },
    {
      id: "completed",
      header: t("completedAt"),
      nowrap: true,
      sortValue: (s) => s.completedAt,
      cell: (s) => <DateText value={s.completedAt} />,
    },
    {
      id: "suggested",
      header: t("suggested"),
      sortValue: (s) => s.suggested.map((p) => p.name).join(" "),
      cell: (s) => {
        const open = s.suggested.filter((p) => !s.creditedIds.includes(p.id));
        if (s.suggested.length === 0) return <span className="text-text-subtle">{t("none")}</span>;
        return (
          <span className="flex flex-wrap items-center gap-2">
            {s.suggested
              .filter((p) => s.creditedIds.includes(p.id))
              .map((p) => (
                <Badge key={p.id} tone="success">
                  {t("creditedBadge", { name: p.name })}
                </Badge>
              ))}
            {open.map((p) =>
              editable ? (
                <Button
                  key={p.id}
                  size="sm"
                  variant="secondary"
                  loading={pending === `${s.projectId}:${p.id}`}
                  aria-label={t("creditOne", { name: p.name, project: s.number })}
                  onClick={() => give(s.projectId, p.id, p.name)}
                >
                  {t("credit", { name: p.name })}
                </Button>
              ) : (
                <span key={p.id}>{p.name}</span>
              ),
            )}
          </span>
        );
      },
    },
    ...(editable
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (s: InstallationSuggestionRow) => (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<UserPlus />}
                aria-label={t("creditOtherOne", { project: s.number })}
                onClick={() => setOther(s)}
              >
                {t("creditOther")}
              </Button>
            ),
          },
        ]
      : []),
  ];

  const creditColumns: SortableColumn<PayrollCreditRow>[] = [
    {
      id: "employee",
      header: t("employee"),
      card: "title",
      hideable: false,
      sortValue: (c) => c.employeeName,
      cell: (c) => <span className="font-medium">{c.employeeName}</span>,
    },
    {
      id: "project",
      header: t("project"),
      card: "subtitle",
      sortValue: (c) => projects.get(c.projectId)?.number,
      cell: (c) => {
        const p = projects.get(c.projectId);
        return p ? (
          <span>
            <span className="numeric">{p.number}</span> {p.title}
          </span>
        ) : (
          "—"
        );
      },
    },
    ...(editable
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (c: PayrollCreditRow) => (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Trash2 />}
                aria-label={t("removeOne", { name: c.employeeName })}
                onClick={() => setRemoving(c)}
              >
                {t("remove")}
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <Card title={t("title")} description={t("description")} padding="none">
        <div className="flex flex-col gap-4">
          {suggestions ? (
            <DataTable
              tableId="payroll-suggestions"
              label={t("suggestionsTitle")}
              columns={suggestionColumns}
              rows={suggestions}
              getRowId={(s) => s.projectId}
              state={sugState}
              onStateChange={setSugState}
              status="ready"
              empty={{ title: t("noInstallations") }}
            />
          ) : null}
          <DataTable
            tableId="payroll-credits"
            label={t("creditedTitle")}
            columns={creditColumns}
            rows={credits}
            getRowId={(c) => c.id}
            state={creditState}
            onStateChange={setCreditState}
            status="ready"
            empty={{ title: t("noCredits") }}
          />
        </div>
      </Card>
      {other ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setOther(null)}
          formId="payroll-credit"
          title={t("creditOtherTitle", { project: other.number })}
          schema={creditSchema}
          defaults={{
            month,
            projectId: other.projectId,
            employeeId:
              employees.find((e) => !other.creditedIds.includes(e.id))?.id ??
              employees[0]?.id ??
              "",
          }}
          fields={[
            {
              name: "employeeId",
              label: t("employee"),
              kind: "select",
              required: true,
              options: employees
                .filter((e) => !other.creditedIds.includes(e.id))
                .map((e) => ({ value: e.id, label: e.name })),
            },
          ]}
          action={credit}
          success={t("creditedOther")}
          onDone={() => setOther(null)}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        tone="danger"
        title={t("removeTitle")}
        description={removing ? t("removeDescription", { name: removing.employeeName }) : undefined}
        confirmLabel={t("remove")}
        onConfirm={async () => {
          if (!removing) return;
          await run(() => removeCredit({ id: removing.id }), t("removed"));
          setRemoving(null);
        }}
      />
    </>
  );
}
