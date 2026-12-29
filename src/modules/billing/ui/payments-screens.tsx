"use client";

import { Ban, HandCoins, ListChecks, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, type ReactNode, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import type { UiLocale } from "@/platform/dates";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  DescriptionList,
  FilterBar,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  useActionRunner,
  useIdempotencyKey,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { PAYMENT_METHODS } from "../db/schema";
import type { OpenStatement } from "../db/payments";
import { periodLabel } from "../periods";
import { recordPaymentSchema } from "../schemas";
import type { PaymentView, ReceivableView } from "../service/payments";
import { DeferralsList } from "./deferrals-list";
import { OpenItems } from "./open-items";
import { typeOptions } from "./receivable-type-label";
import { paymentTableDef, plainTableDef, receivableTableDef } from "./table-defs";
import type { OpenReceivable, ReceivableTypeRow } from "../db/receivables";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type ClientName = Record<string, string>;

/**
 * Payments and receivables (M2 phase 11, ADR-055). Money is recorded and
 * applied by `billing.payment.write`; the services check again. Servicing
 * (`billing.receivables.read`) sees only the per-client receivables.
 */
export function PaymentsScreen({
  payments,
  clients,
  pickable,
  canWrite,
  record,
  today,
  types = [],
}: {
  /** What a payment can be against (CRM revision 1, remark 10). */
  types?: readonly ReceivableTypeRow[];
  payments: PaymentView[];
  clients: { id: string; name: string; idno: string | null }[];
  /** Clients a payment can be recorded for (an approved statement or a receivable). */
  pickable: { id: string; name: string; idno: string | null }[];
  canWrite: boolean;
  record: Action;
  today: string;
}) {
  const t = useTranslations("billing.payments");
  const tt = useTranslations("billing.receivableTypes");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const [state, setState] = useTableUrlState(paymentTableDef);
  const [open, setOpen] = useState(false);
  const names: ClientName = Object.fromEntries(clients.map((c) => [c.id, c.name]));

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<PaymentView>[] = [
    {
      id: "receivedOn",
      header: t("receivedOn"),
      nowrap: true,
      card: "subtitle",
      sortValue: (p) => p.receivedOn,
      cell: (p) => <DateText value={p.receivedOn} />,
    },
    {
      id: "client",
      header: t("client"),
      hideable: false,
      card: "title",
      sortValue: (p) => (p.clientId ? names[p.clientId] : null),
      cell: (p) => <span className="font-medium">{(p.clientId && names[p.clientId]) || "—"}</span>,
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      sortValue: (p) => p.amountBani,
      cell: (p) => <MoneyText bani={p.amountBani} />,
    },
    {
      id: "credit",
      header: t("credit"),
      align: "end",
      sortValue: (p) => p.creditBani,
      cell: (p) => <MoneyText bani={p.creditBani} />,
    },
    {
      id: "method",
      header: t("method"),
      sortValue: (p) => t(`methods.${p.method}`),
      cell: (p) => t(`methods.${p.method}`),
    },
    {
      id: "reference",
      header: t("reference"),
      sortValue: (p) => p.reference,
      cell: (p) => p.reference ?? "—",
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (p) => statusLabel("paymentRecord", p.voidedAt ? "voided" : "recorded"),
      cell: (p) => (
        <StatusBadge domain="paymentRecord" status={p.voidedAt ? "voided" : "recorded"} />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
        actions={
          canWrite ? (
            <Button
              data-guide="payments.record"
              variant="primary"
              iconLeft={<HandCoins />}
              onClick={() => setOpen(true)}
            >
              {t("record")}
            </Button>
          ) : null
        }
      />
      <DataTable
        tableId="billing-payments"
        label={t("title")}
        columns={columns}
        rows={payments}
        getRowId={(p) => p.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(p) => `/billing/payments/${p.id}`}
        linkAs={Link}
        empty={{ title: t("empty"), description: canWrite ? t("emptyHint") : undefined }}
      />
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="record-payment"
          title={t("record")}
          intro={t("recordIntro")}
          schema={recordPaymentSchema}
          idempotent
          defaults={{
            clientId: null,
            receivedOn: today,
            amountBani: null,
            method: "bank_transfer",
            reference: "",
            allocate: "oldest",
            againstTypeId: "",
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
            { name: "receivedOn", label: t("receivedOn"), kind: "date", required: true },
            { name: "amountBani", label: t("amount"), kind: "money", required: true },
            {
              name: "method",
              label: t("method"),
              kind: "select",
              required: true,
              options: PAYMENT_METHODS.map((m) => ({ value: m, label: t(`methods.${m}`) })),
            },
            { name: "reference", label: t("reference"), hint: t("referenceHint") },
            {
              name: "againstTypeId",
              label: t("against"),
              hint: t("againstHint"),
              kind: "select",
              options: [{ value: "", label: t("againstAny") }, ...typeOptions(tt, types, locale)],
            },
            {
              name: "allocate",
              label: t("allocate"),
              kind: "select",
              required: true,
              options: [
                { value: "oldest", label: t("allocateOldest") },
                { value: "none", label: t("allocateNone") },
              ],
            },
          ]}
          action={record}
          success={t("recorded")}
        />
      ) : null}
    </>
  );
}

export function PaymentScreen({
  view,
  againstLabel = null,
  clientName,
  canWrite,
  allocate,
  reverse,
  voidIt,
}: {
  view: {
    payment: PaymentView;
    allocations: {
      id: string;
      statementId: string | null;
      receivableId: string | null;
      description: string | null;
      number: string | null;
      periodMonth: string | null;
      quarterly: boolean;
      amountBani: bigint;
      createdAt: Date;
      reversedAt: Date | null;
    }[];
    open: OpenStatement[];
    openReceivables: readonly OpenReceivable[];
  };
  /** What the payment is against, already labelled; null when not said. */
  againstLabel?: string | null;
  clientName: string | null;
  canWrite: boolean;
  allocate: Action;
  reverse: Action;
  voidIt: Action;
}) {
  const t = useTranslations("billing.payments");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const key = useIdempotencyKey();
  const [confirm, setConfirm] = useState<null | "allocate" | "void" | { reverse: string }>(null);
  const p = view.payment;
  const voided = p.voidedAt !== null;
  const openCount = view.open.length + view.openReceivables.length;
  const canAllocate = canWrite && !voided && p.creditBani > 0n && openCount > 0;
  const active = view.allocations.filter((a) => a.reversedAt === null);
  const [tableState, setTableState] = useTableUrlState(plainTableDef, "a");

  type Row = (typeof view.allocations)[number];
  const columns: SortableColumn<Row>[] = [
    {
      id: "statement",
      header: t("statement"),
      hideable: false,
      card: "title",
      sortValue: (a) => (a.statementId ? a.number : a.description),
      cell: (a) =>
        a.statementId ? (
          <Link href={`/billing/statements/${a.statementId}`} className="font-medium underline">
            {a.number ?? "—"}
          </Link>
        ) : (
          <span className="font-medium">
            {t("receivableItem")}: {a.description ?? "—"}
          </span>
        ),
    },
    {
      id: "month",
      header: t("month"),
      card: "subtitle",
      sortValue: (a) => a.periodMonth,
      cell: (a) =>
        a.periodMonth ? periodLabel(a.periodMonth.slice(0, 7), a.quarterly, locale) : "—",
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      sortValue: (a) => a.amountBani,
      cell: (a) => <MoneyText bani={a.amountBani} />,
    },
    {
      id: "state",
      header: t("status"),
      card: "badge",
      sortValue: (a) => t(a.reversedAt ? "reversed" : "applied"),
      cell: (a) => (a.reversedAt ? t("reversed") : t("applied")),
    },
    {
      id: "actions",
      header: t("actions"),
      hideable: false,
      sortable: false,
      cell: (a) =>
        canWrite && !a.reversedAt && !voided ? (
          <Button
            data-guide="payments.reverse"
            variant="ghost"
            size="sm"
            iconLeft={<Undo2 />}
            onClick={() => setConfirm({ reverse: a.id })}
          >
            {t("reverse")}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("paymentTitle")}
        breadcrumbs={[
          { label: tn("groupBilling") },
          { label: t("title"), href: "/billing/payments" },
          { label: clientName ?? "—" },
        ]}
        actions={
          canWrite && !voided ? (
            <>
              {canAllocate ? (
                <Button
                  data-guide="payments.allocate"
                  variant="primary"
                  iconLeft={<ListChecks />}
                  onClick={() => setConfirm("allocate")}
                >
                  {t("allocateOldestButton")}
                </Button>
              ) : null}
              {/* A bank payment is voided by reversing its bank match (bank_payment). */}
              {p.bankTransactionId === null ? (
                <Button variant="secondary" iconLeft={<Ban />} onClick={() => setConfirm("void")}>
                  {t("void")}
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      {voided ? (
        <Alert tone="info" title={t("voidedTitle")}>
          {p.voidReason}
        </Alert>
      ) : null}
      <Card>
        <DescriptionList
          columns={2}
          items={[
            {
              label: t("client"),
              value: p.clientId ? (
                <Link href={`/billing/clients/${p.clientId}`} className="underline">
                  {clientName ?? "—"}
                </Link>
              ) : (
                "—"
              ),
            },
            { label: t("receivedOn"), value: <DateText value={p.receivedOn} /> },
            { label: t("amount"), value: <MoneyText bani={p.amountBani} /> },
            { label: t("credit"), value: <MoneyText bani={p.creditBani} /> },
            { label: t("method"), value: t(`methods.${p.method}`) },
            { label: t("reference"), value: p.reference ?? "—" },
            { label: t("against"), value: againstLabel ?? t("againstAny") },
          ]}
        />
      </Card>
      <DataTable
        tableId="billing-payment-allocations"
        label={t("allocations")}
        columns={columns}
        rows={view.allocations}
        getRowId={(a) => a.id}
        state={tableState}
        onStateChange={setTableState}
        status="ready"
        empty={{ title: t("noAllocations") }}
      />
      {canAllocate ? (
        <p className="text-secondary text-text-muted">{t("openHint", { count: openCount })}</p>
      ) : null}
      <ConfirmDialog
        guideId="payments.allocate-yes"
        open={confirm === "allocate"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("allocateTitle")}
        description={t("allocateDescription")}
        confirmLabel={t("allocateOldestButton")}
        onConfirm={async () => {
          await run(
            () => allocate(key.withKey({ paymentId: p.id, allocate: "oldest" })),
            t("allocated"),
          );
          key.renew();
        }}
      />
      <ConfirmDialog
        open={confirm === "void"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("voidTitle")}
        description={t("voidDescription", { count: active.length })}
        confirmLabel={t("void")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          await run(() => voidIt({ paymentId: p.id, reason }), t("voidedDone"));
        }}
      />
      <ConfirmDialog
        guideId="payments.reverse-yes"
        open={typeof confirm === "object" && confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("reverseTitle")}
        description={t("reverseDescription")}
        confirmLabel={t("reverse")}
        askReason
        onConfirm={async (reason) => {
          if (typeof confirm !== "object" || confirm === null) return;
          await run(
            () => reverse({ allocationId: confirm.reverse, ...(reason ? { reason } : {}) }),
            t("reversedDone"),
          );
        }}
      />
    </>
  );
}

export function ReceivablesScreen({
  rows,
  today,
  canOpenAccounts,
  exportHref,
  openItems,
  deferrals,
  remind,
}: {
  rows: ReceivableView[];
  today: string;
  canOpenAccounts: boolean;
  exportHref: string | null;
  /** Itemized open items and Add receivable (CRM revision 1); `billing.read` only. */
  openItems?: ComponentProps<typeof OpenItems>;
  /** Due date deferrals (ADR-085); `billing.read` only. */
  deferrals?: ComponentProps<typeof DeferralsList>;
  /** Slot: "Remind overdue clients" (ADR-086), composed by the page. */
  remind?: ReactNode;
}) {
  const t = useTranslations("billing.receivables");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(receivableTableDef);
  const status = state.filters.status as string | undefined;
  const q = state.q?.trim().toLocaleLowerCase() ?? "";
  const shown = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      (!q || (r.clientName ?? "").toLocaleLowerCase().includes(q)),
  );
  const overdue = rows.reduce((sum, r) => sum + r.overdueBani, 0n);
  const outstanding = rows.reduce((sum, r) => sum + r.outstandingBani, 0n);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<ReceivableView>[] = [
    {
      id: "client",
      header: t("client"),
      hideable: false,
      card: "title",
      sortValue: (r) => r.clientName,
      cell: (r) => <span className="font-medium">{r.clientName ?? "—"}</span>,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (r) => statusLabel("receivable", r.status),
      cell: (r) => <StatusBadge domain="receivable" status={r.status} />,
    },
    {
      id: "outstanding",
      header: t("outstanding"),
      align: "end",
      card: "subtitle",
      sortValue: (r) => r.outstandingBani,
      cell: (r) => <MoneyText bani={r.outstandingBani} />,
    },
    {
      id: "overdue",
      header: t("overdue"),
      align: "end",
      sortValue: (r) => r.overdueBani,
      cell: (r) => <MoneyText bani={r.overdueBani} />,
    },
    {
      id: "oldest",
      header: t("oldestOverdue"),
      nowrap: true,
      sortValue: (r) => r.oldestOverdue,
      cell: (r) => (r.oldestOverdue ? <DateText value={r.oldestOverdue} /> : "—"),
    },
    {
      id: "statements",
      header: t("statements"),
      align: "end",
      sortValue: (r) => r.statements,
      cell: (r) => <span className="numeric">{r.statements}</span>,
    },
    {
      id: "credit",
      header: t("credit"),
      align: "end",
      sortValue: (r) => r.creditBani,
      cell: (r) => <MoneyText bani={r.creditBani} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { date: today })}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
        actions={
          remind || exportHref ? (
            <>
              {remind}
              {exportHref ? (
                <a href={exportHref} className={buttonVariants({ variant: "secondary" })} download>
                  {t("export")}
                </a>
              ) : null}
            </>
          ) : null
        }
      />
      <Card>
        <DescriptionList
          columns={2}
          items={[
            { label: t("totalOutstanding"), value: <MoneyText bani={outstanding} /> },
            { label: t("totalOverdue"), value: <MoneyText bani={overdue} /> },
          ]}
        />
      </Card>
      <DataTable
        tableId="billing-receivables"
        label={t("title")}
        columns={columns}
        rows={shown}
        getRowId={(r) => r.clientId}
        state={state}
        onStateChange={setState}
        status="ready"
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "status",
                label: t("status"),
                kind: "single",
                options: (["overdue", "open", "credit"] as const).map((s) => ({
                  value: s,
                  label: t(`statuses.${s}`),
                })),
              },
            ]}
          />
        }
        rowHref={canOpenAccounts ? (r) => `/billing/clients/${r.clientId}` : undefined}
        linkAs={Link}
        empty={rows.length === 0 ? { title: t("empty") } : { title: t("noMatch") }}
      />
      {deferrals && deferrals.deferrals.length ? <DeferralsList {...deferrals} /> : null}
      {openItems ? <OpenItems {...openItems} /> : null}
    </>
  );
}

export function ClientAccountScreen({
  clientName,
  account,
  actions,
  children,
}: {
  clientName: string;
  /** Slots (ADR-086): "Send reminder" in the header, the messages log below. */
  actions?: ReactNode;
  children?: ReactNode;
  account: {
    today: string;
    statements: {
      id: string;
      number: string | null;
      periodMonth: string;
      quarterly: boolean;
      dueDate: string | null;
      totalBani: bigint;
      paidBani: bigint;
      paymentStatus: string;
      overdue: boolean;
    }[];
    payments: PaymentView[];
  };
}) {
  const t = useTranslations("billing.account");
  const tp = useTranslations("billing.payments");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const [sState, setSState] = useTableUrlState(plainTableDef, "s");
  const [pState, setPState] = useTableUrlState(plainTableDef, "p");
  type S = (typeof account.statements)[number];
  const statusLabel = useStatusLabel();
  const statementColumns: SortableColumn<S>[] = [
    {
      id: "number",
      header: t("statement"),
      hideable: false,
      card: "title",
      sortValue: (s) => s.number,
      cell: (s) => (
        <Link href={`/billing/statements/${s.id}`} className="font-medium underline">
          {s.number ?? "—"}
        </Link>
      ),
    },
    {
      id: "month",
      header: t("month"),
      card: "subtitle",
      sortValue: (s) => s.periodMonth,
      cell: (s) => periodLabel(s.periodMonth.slice(0, 7), s.quarterly, locale),
    },
    {
      id: "due",
      header: t("dueDate"),
      nowrap: true,
      sortValue: (s) => s.dueDate,
      cell: (s) => (s.dueDate ? <DateText value={s.dueDate} /> : "—"),
    },
    {
      id: "total",
      header: t("total"),
      align: "end",
      sortValue: (s) => s.totalBani,
      cell: (s) => <MoneyText bani={s.totalBani} />,
    },
    {
      id: "paid",
      header: t("paid"),
      align: "end",
      sortValue: (s) => s.paidBani,
      cell: (s) => <MoneyText bani={s.paidBani} />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (s) =>
        statusLabel(
          "payment",
          s.overdue ? "overdue" : (s.paymentStatus as "paid" | "partial" | "unpaid"),
        ),
      cell: (s) => (
        <StatusBadge
          domain="payment"
          status={s.overdue ? "overdue" : (s.paymentStatus as "paid" | "partial" | "unpaid")}
        />
      ),
    },
  ];
  const paymentColumns: SortableColumn<PaymentView>[] = [
    {
      id: "receivedOn",
      header: tp("receivedOn"),
      card: "title",
      sortValue: (p) => p.receivedOn,
      cell: (p) => <DateText value={p.receivedOn} />,
    },
    {
      id: "amount",
      header: tp("amount"),
      align: "end",
      sortValue: (p) => p.amountBani,
      cell: (p) => <MoneyText bani={p.amountBani} />,
    },
    {
      id: "credit",
      header: tp("credit"),
      align: "end",
      sortValue: (p) => p.creditBani,
      cell: (p) => <MoneyText bani={p.creditBani} />,
    },
    {
      id: "reference",
      header: tp("reference"),
      sortValue: (p) => p.reference,
      cell: (p) => p.reference ?? "—",
    },
    {
      id: "status",
      header: tp("status"),
      card: "badge",
      sortValue: (p) => statusLabel("paymentRecord", p.voidedAt ? "voided" : "recorded"),
      cell: (p) => (
        <StatusBadge domain="paymentRecord" status={p.voidedAt ? "voided" : "recorded"} />
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title={clientName}
        description={t("description")}
        breadcrumbs={[
          { label: tn("groupBilling") },
          { label: tn("receivables"), href: "/billing/receivables" },
          { label: clientName },
        ]}
        actions={actions}
      />
      <DataTable
        tableId="billing-account-statements"
        label={t("statements")}
        columns={statementColumns}
        rows={account.statements}
        getRowId={(s) => s.id}
        state={sState}
        onStateChange={setSState}
        status="ready"
        empty={{ title: t("noStatements") }}
      />
      <DataTable
        tableId="billing-account-payments"
        label={t("payments")}
        columns={paymentColumns}
        rows={account.payments}
        getRowId={(p) => p.id}
        state={pState}
        onStateChange={setPState}
        status="ready"
        rowHref={(p) => `/billing/payments/${p.id}`}
        linkAs={Link}
        empty={{ title: t("noPayments") }}
      />
      {children}
    </>
  );
}
