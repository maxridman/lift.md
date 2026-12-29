"use client";

import { Check, Tag, Undo2, UserCheck, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { z } from "zod";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatDateTime } from "@/platform/dates";
import {
  Alert,
  announceSaved,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  DescriptionList,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Tabs,
  useProblem,
  useTableUrlState,
  useToast,
  useStatusLabel,
} from "@/ui";

import { signedBani } from "./signed-bani";

import { groupIban } from "./accounts-screen";

/*
 * The bank review queue (M3 phase 7): lines to review, unmatched credits,
 * decided lines and debits to categorize; one line with its suggestions,
 * matching by hand, categories and reversal. Buttons show only with the
 * right permission; every action checks again on the server.
 */

export const QUEUE_TABS = ["review", "unmatched", "matched", "debits"] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

/** A queue row (serializable; money as a string). */
export interface QueueRow {
  id: string;
  bookingDate: string;
  direction: "credit" | "debit";
  amountBani: string;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  purpose: string | null;
  status: StatusOf<"bankLine">;
  rule: string | null;
  /** Client or category the best suggestion or the decision names. */
  target: string | null;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const RULES = new Set(["R1", "R2", "R3", "E1", "manual"]);

export function BankQueueScreen({
  tab,
  rows,
  counts,
  narrowed = null,
}: {
  tab: QueueTab;
  rows: QueueRow[];
  counts: Record<QueueTab, number>;
  /** Set when the list is narrowed by a link (the overview's spending): what to say. */
  narrowed?: { category: string | null; month: string | null } | null;
}) {
  const t = useTranslations("bank.queue");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const ruleLabel = (rule: string | null) =>
    rule && RULES.has(rule) ? t(`rules.${rule}` as "rules.R1") : null;
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<QueueRow>[] = [
    {
      id: "date",
      header: t("date"),
      card: "subtitle",
      sortValue: (r) => r.bookingDate,
      cell: (r) => <DateText value={r.bookingDate} />,
    },
    {
      id: "counterparty",
      header: t("counterparty"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.counterpartyName,
      cell: (r) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate">{r.counterpartyName ?? "—"}</span>
          {r.counterpartyIban ? (
            <span className="font-mono text-label text-text-muted">
              {groupIban(r.counterpartyIban)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "purpose",
      header: t("purpose"),
      sortValue: (r) => r.purpose,
      cell: (r) => <span className="line-clamp-2 text-label">{r.purpose ?? "—"}</span>,
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      sortValue: (r) => signedBani(r),
      cell: (r) => (
        <span className="flex flex-col items-end">
          <MoneyText bani={BigInt(r.amountBani)} />
          <span className="text-label text-text-muted">
            {r.direction === "credit" ? t("credit") : t("debit")}
          </span>
        </span>
      ),
    },
    {
      id: "target",
      header: t("target"),
      sortValue: (r) => r.target,
      cell: (r) =>
        r.target ? (
          <span className="flex flex-col">
            <span className="truncate">{r.target}</span>
            {ruleLabel(r.rule) ? (
              <span className="text-label text-text-muted">{ruleLabel(r.rule)}</span>
            ) : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (r) => statusLabel("bankLine", r.status),
      cell: (r) => <StatusBadge domain="bankLine" status={r.status} />,
    },
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("intro")}
        breadcrumbs={[{ label: tn("groupBank") }, { label: t("title") }]}
      />
      <Tabs
        guideId="bank.tab"
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={QUEUE_TABS.map((v) => ({
          value: v,
          label: t(`tabs.${v}`),
          count: counts[v],
          content: null,
        }))}
      />
      {narrowed ? (
        <Alert
          tone="info"
          title={t("narrowed")}
          action={
            <Link href={`/bank/transactions?tab=${tab}`} className="text-primary hover:underline">
              {t("showAll")}
            </Link>
          }
        >
          {[narrowed.category, narrowed.month].filter(Boolean).join(" · ")}
        </Alert>
      ) : null}
      <DataTable
        tableId={`bank-queue-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(r) => `/bank/transactions/${r.id}`}
        linkAs={Link}
        empty={{ title: t(`empty.${tab}`) }}
      />
      {counts[tab] > rows.length ? (
        <p className="text-label text-text-muted">{t("limited")}</p>
      ) : null}
    </>
  );
}

export interface LineSuggestion {
  id: string;
  rule: string;
  target: string;
  kind: "client" | "category";
  /** Statements the plan pays, and the amount; none means client credit. */
  planCount: number;
  planBani: string;
}

export interface LineDecision {
  id: string;
  kind: "client_payment" | "category";
  target: string;
  rule: string | null;
  auto: boolean;
  paymentId: string | null;
  decidedAt: string;
  reversedAt: string | null;
  reverseReason: string | null;
}

export interface LineView {
  id: string;
  bookingDate: string;
  direction: "credit" | "debit";
  amountBani: string;
  status: StatusOf<"bankLine">;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  counterpartyIdno: string | null;
  purpose: string | null;
  documentNumber: string | null;
  account: string | null;
  suggestions: LineSuggestion[];
  decisions: LineDecision[];
}

type Run<I> = (raw: I) => Promise<ActionResult<unknown>>;

export interface LineActions {
  confirm: Run<{ suggestionId: string }>;
  reject: Run<{ suggestionId: string }>;
  reverse: Run<{ transactionId: string; reason: string }>;
  matchByHand: Run<unknown>;
  categorize: Run<unknown>;
}

const byHandSchema = z.object({
  transactionId: z.uuid(),
  clientId: z.uuid(),
  allocate: z.enum(["oldest", "none"]),
});
const categorySchema = z.object({
  transactionId: z.uuid(),
  categoryId: z.uuid(),
  remember: z.boolean(),
});

export function BankLineScreen({
  line,
  clients,
  categories,
  can,
  actions,
}: {
  line: LineView;
  clients: { id: string; name: string; idno: string | null }[];
  categories: { id: string; name: string; appliesTo: string }[];
  can: { match: boolean; payments: boolean; assign: boolean; remember: boolean };
  actions: LineActions;
}) {
  const t = useTranslations("bank.queue");
  const tn = useTranslations("nav");
  const router = useRouter();
  const report = useProblem();
  const toast = useToast();
  const [open, setOpen] = useState<null | "byHand" | "category" | "reverse">(null);
  // One decision at a time: a second click waits for the first answer.
  const [busy, setBusy] = useState<string | null>(null);
  const decided = line.status === "matched" || line.status === "categorized";
  const active = line.decisions.find((d) => d.reversedAt === null) ?? null;
  const canClient = can.match && can.payments;
  const run = async (key: string, work: () => Promise<ActionResult<unknown>>, done: string) => {
    if (busy) return;
    setBusy(key);
    try {
      const result = await work();
      if (!result.ok) {
        report(result.problem);
        return;
      }
      announceSaved();
      toast.add({ tone: "success", title: done });
      router.refresh();
    } finally {
      setBusy(null);
    }
  };
  const ruleLabel = (rule: string | null) =>
    rule && RULES.has(rule) ? t(`rules.${rule}` as "rules.R1") : "";
  const mayDecide = (s: LineSuggestion) => (s.kind === "client" ? canClient : can.assign);
  const mayReverse = active !== null && (active.kind === "client_payment" ? canClient : can.assign);
  const fitting = categories.filter(
    (c) => c.appliesTo === "both" || c.appliesTo === line.direction,
  );
  return (
    <>
      <PageHeader
        title={line.counterpartyName ?? t("unknownPayer")}
        description={line.direction === "credit" ? t("credit") : t("debit")}
        breadcrumbs={[
          { label: tn("groupBank") },
          { label: t("title"), href: "/bank/transactions" },
          { label: line.bookingDate },
        ]}
        status={<StatusBadge domain="bankLine" status={line.status} />}
        actions={
          decided ? (
            mayReverse ? (
              <Button
                data-guide="bank.reverse"
                variant="secondary"
                iconLeft={<Undo2 />}
                onClick={() => setOpen("reverse")}
              >
                {t("reverse")}
              </Button>
            ) : null
          ) : (
            <>
              {line.direction === "credit" && canClient && clients.length > 0 ? (
                <Button iconLeft={<UserCheck />} onClick={() => setOpen("byHand")}>
                  {t("matchByHand")}
                </Button>
              ) : null}
              {can.assign ? (
                <Button
                  data-guide="bank.categorize"
                  variant="secondary"
                  iconLeft={<Tag />}
                  onClick={() => setOpen("category")}
                >
                  {t("categorize")}
                </Button>
              ) : null}
            </>
          )
        }
      />
      <Card title={t("facts")}>
        <DescriptionList
          items={[
            { label: t("amount"), value: <MoneyText bani={BigInt(line.amountBani)} /> },
            { label: t("date"), value: <DateText value={line.bookingDate} /> },
            {
              label: t("iban"),
              value: line.counterpartyIban ? (
                <span className="font-mono">{groupIban(line.counterpartyIban)}</span>
              ) : (
                "—"
              ),
            },
            { label: t("idno"), value: line.counterpartyIdno ?? "—" },
            { label: t("document"), value: line.documentNumber ?? "—" },
            { label: t("account"), value: line.account ?? "—" },
            { label: t("purpose"), value: line.purpose ?? "—", wide: true },
          ]}
        />
      </Card>
      {!decided ? (
        <Card
          data-guide="bank.suggestions"
          title={t("suggestions")}
          description={t("suggestionsHint")}
        >
          {line.suggestions.length === 0 ? (
            <p className="text-body text-text-muted">{t("noSuggestions")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {line.suggestions.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center gap-3 py-3"
                  data-suggestion={s.rule}
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{s.target}</span>
                    <span className="text-label text-text-muted">
                      {ruleLabel(s.rule) || s.rule}
                      {" · "}
                      {s.kind === "category"
                        ? t("planCategory")
                        : s.planCount === 0
                          ? t("planCredit")
                          : t("planStatements", { count: s.planCount })}
                    </span>
                  </div>
                  {s.kind === "client" && s.planCount > 0 ? (
                    <MoneyText bani={BigInt(s.planBani)} />
                  ) : null}
                  {mayDecide(s) ? (
                    <span className="flex gap-2">
                      <Button
                        data-guide="bank.confirm"
                        size="sm"
                        iconLeft={<Check />}
                        loading={busy === `confirm:${s.id}`}
                        disabled={busy !== null}
                        onClick={() =>
                          run(
                            `confirm:${s.id}`,
                            () => actions.confirm({ suggestionId: s.id }),
                            t("confirmed"),
                          )
                        }
                      >
                        {t("confirm")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<X />}
                        loading={busy === `reject:${s.id}`}
                        disabled={busy !== null}
                        onClick={() =>
                          run(
                            `reject:${s.id}`,
                            () => actions.reject({ suggestionId: s.id }),
                            t("rejected"),
                          )
                        }
                      >
                        {t("reject")}
                      </Button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
      <Card title={t("decisions")}>
        {line.decisions.length === 0 ? (
          <p className="text-body text-text-muted">{t("noDecisions")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {line.decisions.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">
                    {d.paymentId ? (
                      <Link href={`/billing/payments/${d.paymentId}`} className="underline">
                        {d.target}
                      </Link>
                    ) : (
                      d.target
                    )}
                  </span>
                  <span className="text-label text-text-muted">
                    {d.auto ? t("auto") : ruleLabel(d.rule)}
                    {" · "}
                    {formatDateTime(d.decidedAt)}
                  </span>
                  {d.reversedAt ? (
                    <span className="text-label text-text-muted">
                      {t("reversedOn", {
                        date: formatDateTime(d.reversedAt),
                        reason: d.reverseReason ?? "",
                      })}
                    </span>
                  ) : null}
                </div>
                <Badge tone={d.reversedAt ? "neutral" : "success"}>
                  {d.reversedAt ? t("reversedBadge") : t("activeBadge")}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {!decided && !canClient && !can.assign ? <Alert tone="info" title={t("readOnly")} /> : null}
      {open === "byHand" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setOpen(null)}
          formId="bank-match-by-hand"
          title={t("matchByHand")}
          intro={t("matchByHandIntro")}
          schema={byHandSchema}
          defaults={{ transactionId: line.id, clientId: null, allocate: "oldest" }}
          fields={[
            {
              name: "clientId",
              label: t("client"),
              kind: "search",
              required: true,
              options: clients.map((c) => ({
                value: c.id,
                label: c.name,
                hint: c.idno ?? undefined,
              })),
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
          action={actions.matchByHand}
          success={t("confirmed")}
        />
      ) : null}
      {open === "category" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setOpen(null)}
          formId="bank-categorize"
          title={t("categorize")}
          schema={categorySchema}
          defaults={{ transactionId: line.id, categoryId: null, remember: false }}
          fields={[
            {
              name: "categoryId",
              label: t("category"),
              kind: "select",
              required: true,
              options: fitting.map((c) => ({ value: c.id, label: c.name })),
            },
            ...(can.remember && (line.counterpartyIban || line.counterpartyIdno)
              ? [{ name: "remember" as const, label: t("remember"), kind: "checkbox" as const }]
              : []),
          ]}
          action={actions.categorize}
          success={t("categorized")}
        />
      ) : null}
      <ConfirmDialog
        guideId="bank.reverse-yes"
        open={open === "reverse"}
        onOpenChange={(o) => !o && setOpen(null)}
        title={t("reverseTitle")}
        description={active?.kind === "client_payment" ? t("reversePayment") : t("reverseCategory")}
        confirmLabel={t("reverse")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          await run(
            "reverse",
            () => actions.reverse({ transactionId: line.id, reason: reason ?? "" }),
            t("reversed"),
          );
        }}
      />
    </>
  );
}
