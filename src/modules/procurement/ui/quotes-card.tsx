"use client";

import {
  Banknote,
  Check,
  ClipboardPaste,
  ListTree,
  MessageSquareText,
  Pencil,
  Percent,
  Plus,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { OfficialRateView } from "@/modules/currency";
import type { ActionResult } from "@/platform/action";
import { formatAmount, formatPercentBp } from "@/platform/money";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  DescriptionList,
  Drawer,
  FinancialSummary,
  MoneyText,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { setImportRateSchema, setPaidAmountSchema } from "../schemas";
import type { PartSearchView } from "../service/part-search";
import type { ImportRate, PreviousPrice, QuoteView } from "../service/quotes";
import type { SupplierAnswerView } from "../service/supplier-answer";
import {
  type LiftKind,
  PartSearchForm,
  PartSearchList,
  type PartSearchProps,
  PartSearchResults,
} from "./part-search";
import { draftOfAnswer, draftOfOffer, type QuoteDraft, type QuoteItem } from "./quote-draft";
import { QuoteForm } from "./quote-form";
import { SupplierAnswerForm, SupplierAnswerReading, SupplierRequest } from "./supplier-messages";
import { trimZeros } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface QuotesCardProps {
  requestId: string;
  /** The day in Chisinau, for new quotes and rates. */
  today: string;
  items: readonly QuoteItem[];
  quotes: readonly QuoteView[];
  /** What the same part numbers cost before. */
  previous?: readonly PreviousPrice[];
  paidBani: bigint | null;
  rates: readonly ImportRate[];
  /** The National Bank's latest rates, for the quote form. */
  exchangeRates?: readonly OfficialRateView[];
  suppliers: { value: string; label: string }[];
  /** Searching the web for a part, for whoever may (ADR-108). */
  search?: PartSearchProps | null;
  /** Reading a supplier's pasted answer, for whoever may (ADR-109). */
  readAnswer?: ((values: unknown) => Promise<ActionResult<SupplierAnswerView>>) | null;
  /** The elevator the request is for. */
  lift?: LiftKind;
  /** The request has a safety part. */
  safety?: boolean;
  can: { edit: boolean; recordPaid: boolean; settings: boolean };
  actions: {
    create: Action;
    update: Action;
    withdraw: Action;
    choose: Action;
    paid: Action;
    rate: Action;
  };
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

type Open =
  | null
  | { kind: "paid" | "rates" | "write" | "paste" }
  | { kind: "reading"; answer: SupplierAnswerView }
  | { kind: "new"; draft?: QuoteDraft }
  | { kind: "search"; from: PartSearchView | null }
  | { kind: "found"; search: PartSearchView }
  | { kind: "edit" | "details" | "withdraw"; quote: QuoteView };

/**
 * Suppliers' quotes on a purchase request, compared by what they cost
 * delivered (ADR-106). Rendered only for holders of procurement.quote.read;
 * the services check again.
 */
export function QuotesCard(props: QuotesCardProps) {
  const { requestId, today, items, quotes, paidBani, rates, suppliers, can, actions } = props;
  const previous = props.previous ?? [];
  const exchangeRates = props.exchangeRates ?? [];
  const { search = null, readAnswer = null, safety = false } = props;
  const lift = props.lift ?? { make: null, model: null };
  const t = useTranslations("procurement.quotes");
  const ts = useTranslations("procurement.partSearch");
  const tw = useTranslations("procurement.supplierRequest");
  const ta = useTranslations("procurement.supplierAnswer");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef, "q");
  const [open, setOpen] = useState<Open>(null);
  /** Still wanted after its window is closed: the button opens it again. */
  const [reading, setReading] = useState<SupplierAnswerView | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (o: boolean) => !o && setOpen(null);

  const choose = async (quote: QuoteView, chosen: boolean) => {
    setBusy(true);
    try {
      await run(
        () => actions.choose({ id: quote.id, version: quote.version, chosen }),
        t(chosen ? "chosenDone" : "releasedDone"),
      );
    } catch {
      // The runner has shown the problem.
    } finally {
      setBusy(false);
    }
  };

  const columns: SortableColumn<QuoteView>[] = [
    {
      id: "seller",
      header: t("seller"),
      card: "title",
      hideable: false,
      sortValue: (q) => q.seller,
      cell: (q) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{q.seller}</span>
          {q.chosen ? <Badge tone="primary">{t("chosen")}</Badge> : null}
          {q.cheapest ? <Badge tone="success">{t("cheapest")}</Badge> : null}
          {q.validUntil && q.validUntil < today && can.edit ? (
            <Badge tone="warning">{t("expired")}</Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: "delivered",
      header: t("delivered"),
      align: "end",
      hideable: false,
      sortValue: (q) => q.cost.totalBani,
      cell: (q) => <CostText quote={q} bani={q.cost.totalBani} />,
    },
    {
      id: "net",
      header: t("withoutVat"),
      align: "end",
      sortValue: (q) => q.cost.netBani,
      cell: (q) => <CostText quote={q} bani={q.cost.netBani} />,
    },
    {
      id: "gaps",
      header: t("notKnown"),
      sortValue: (q) => q.cost.missing.length + (q.coversAll ? 0 : 1),
      cell: (q) => {
        const gaps = [
          ...(q.coversAll ? [] : [t("notAllItems")]),
          ...q.cost.missing.map((m) => t(`parts.${m}`)),
        ];
        return gaps.length > 0 ? <span className="whitespace-normal">{gaps.join(", ")}</span> : "—";
      },
    },
    {
      id: "days",
      header: t("deliveryDays"),
      align: "end",
      sortValue: (q) => q.deliveryDays,
      cell: (q) => <span className="numeric">{q.deliveryDays ?? "—"}</span>,
    },
    {
      id: "actions",
      header: t("actions"),
      align: "end",
      sortable: false as const,
      cell: (q) => (
        <span className="flex flex-wrap gap-1 max-md:flex-col max-md:items-start md:justify-end">
          <Button
            size="sm"
            variant="ghost"
            iconLeft={<ListTree />}
            aria-label={`${t("details")}: ${q.seller}`}
            onClick={() => setOpen({ kind: "details", quote: q })}
          >
            {t("details")}
          </Button>
          {can.edit && !q.chosen ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Pencil />}
                aria-label={`${t("edit")}: ${q.seller}`}
                onClick={() => setOpen({ kind: "edit", quote: q })}
              >
                {t("edit")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<Trash2 />}
                aria-label={`${t("withdraw")}: ${q.seller}`}
                onClick={() => setOpen({ kind: "withdraw", quote: q })}
              >
                {t("withdraw")}
              </Button>
            </>
          ) : null}
          {can.edit && q.chosen ? (
            <Button
              size="sm"
              variant="ghost"
              iconLeft={<Undo2 />}
              disabled={busy}
              onClick={() => choose(q, false)}
            >
              {t("release")}
            </Button>
          ) : null}
          {can.edit && !q.chosen && q.coversAll ? (
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<Check />}
              disabled={busy}
              aria-label={`${t("choose")}: ${q.seller}`}
              onClick={() => choose(q, true)}
            >
              {t("choose")}
            </Button>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <Card
      title={t("title")}
      description={t("description")}
      actions={
        <>
          {can.settings ? (
            <Button
              variant="secondary"
              iconLeft={<Percent />}
              onClick={() => setOpen({ kind: "rates" })}
            >
              {t("rates.title")}
            </Button>
          ) : null}
          {can.recordPaid ? (
            <Button
              variant="secondary"
              iconLeft={<Banknote />}
              onClick={() => setOpen({ kind: "paid" })}
            >
              {t("recordPaid")}
            </Button>
          ) : null}
          {can.edit && search ? (
            <Button
              data-guide="quotes.search"
              variant="secondary"
              iconLeft={<Search />}
              onClick={() => setOpen({ kind: "search", from: null })}
            >
              {ts("find")}
            </Button>
          ) : null}
          {can.edit ? (
            <Button
              data-guide="quotes.write"
              variant="secondary"
              iconLeft={<MessageSquareText />}
              onClick={() => setOpen({ kind: "write" })}
            >
              {tw("title")}
            </Button>
          ) : null}
          {can.edit && readAnswer ? (
            <Button
              data-guide="quotes.paste"
              variant="secondary"
              iconLeft={<ClipboardPaste />}
              onClick={() =>
                setOpen(reading ? { kind: "reading", answer: reading } : { kind: "paste" })
              }
            >
              {ta("title")}
            </Button>
          ) : null}
          {can.edit ? (
            <Button
              data-guide="quotes.add"
              iconLeft={<Plus />}
              onClick={() => setOpen({ kind: "new" })}
            >
              {t("add")}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {paidBani !== null ? (
          <DescriptionList
            items={[{ label: t("paidTotal"), value: <MoneyText bani={paidBani} /> }]}
          />
        ) : null}
        <DataTable
          tableId="procurement-quotes"
          label={t("title")}
          columns={columns}
          rows={quotes}
          getRowId={(q) => q.id}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("empty"), description: can.edit ? t("emptyHint") : undefined }}
        />
        <PreviousPrices previous={previous} items={items} />
        <PartSearchList
          searches={search?.latest ?? []}
          items={items}
          onOpen={(s) => setOpen({ kind: "found", search: s })}
        />
      </div>

      {open?.kind === "new" || open?.kind === "edit" ? (
        <QuoteForm
          onOpenChange={close}
          requestId={requestId}
          today={today}
          items={items}
          suppliers={suppliers}
          rates={exchangeRates}
          quote={open.kind === "edit" ? open.quote : null}
          draft={open.kind === "new" ? open.draft : null}
          action={open.kind === "edit" ? actions.update : actions.create}
        />
      ) : null}
      {open?.kind === "search" && search ? (
        <PartSearchForm
          requestId={requestId}
          items={items}
          search={search}
          lift={lift}
          from={open.from}
          onOpenChange={close}
          onStarted={(s) => setOpen({ kind: "found", search: s })}
        />
      ) : null}
      {open?.kind === "found" ? (
        <PartSearchResults
          key={open.search.id}
          started={open.search}
          item={items.find((i) => i.id === open.search.lineId)}
          canAdd={can.edit}
          onAdd={(offer, lineId) =>
            setOpen({
              kind: "new",
              draft: draftOfOffer(offer, lineId, {
                found: ts("quoteNote", { title: offer.title }),
                price: (price) => ts("quotePrice", { price }),
                minimum: (quantity) => ts("minimum", { quantity }),
              }),
            })
          }
          onAgain={(s) => setOpen({ kind: "search", from: s })}
          onOpenChange={close}
        />
      ) : null}
      {open?.kind === "write" ? (
        <SupplierRequest items={items} lift={lift} safety={safety} onOpenChange={close} />
      ) : null}
      {open?.kind === "paste" && readAnswer ? (
        <SupplierAnswerForm
          requestId={requestId}
          action={readAnswer}
          onOpenChange={close}
          onStarted={(answer) => {
            setReading(answer);
            setOpen({ kind: "reading", answer });
          }}
        />
      ) : null}
      {open?.kind === "reading" ? (
        <SupplierAnswerReading
          key={open.answer.id}
          started={open.answer}
          onOpenChange={close}
          onRetry={() => {
            setReading(null);
            setOpen({ kind: "paste" });
          }}
          onRead={(read) => {
            setReading(null);
            setOpen({
              kind: "new",
              draft: draftOfAnswer(read, items, {
                title: ta("note"),
                minimum: (quantity) => ts("minimum", { quantity }),
                delivery: (text) => ta("noteDelivery", { text }),
                days: (text) => ta("noteDays", { text }),
                valid: (text) => ta("noteValid", { text }),
              }),
            });
          }}
        />
      ) : null}
      {open?.kind === "details" ? (
        <QuoteDetails quote={open.quote} items={items} onOpenChange={close} />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "withdraw"}
        onOpenChange={close}
        title={t("withdrawTitle")}
        description={t("withdrawDescription")}
        confirmLabel={t("withdraw")}
        tone="danger"
        onConfirm={async () => {
          if (open?.kind !== "withdraw") return;
          const { id, version } = open.quote;
          await run(() => actions.withdraw({ id, version }), t("withdrawn"));
          setOpen(null);
        }}
      />
      {open?.kind === "paid" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="request-paid"
          title={t("recordPaid")}
          intro={t("paidIntro")}
          schema={setPaidAmountSchema}
          defaults={{ requestId, paidBani }}
          fields={[{ name: "paidBani", label: t("paidTotal"), kind: "money", required: true }]}
          action={actions.paid}
          success={t("paidSaved")}
        />
      ) : null}
      {open?.kind === "rates" ? (
        <RatesForm rates={rates} today={today} action={actions.rate} onOpenChange={close} />
      ) : null}
    </Card>
  );
}

/** Earlier orders of the same part numbers, so a new quote has something to stand against. */
function PreviousPrices({
  previous,
  items,
}: {
  previous: readonly PreviousPrice[];
  items: readonly QuoteItem[];
}) {
  const t = useTranslations("procurement.quotes");
  if (previous.length === 0) return null;
  const nameOf = new Map(items.map((i) => [i.id, i.name]));
  return (
    <section aria-label={t("previous.title")} className="flex flex-col gap-2">
      <h3 className="text-body font-medium">{t("previous.title")}</h3>
      <ul className="flex flex-col divide-y divide-border">
        {previous.map((p) => (
          <li
            key={`${p.requestLineId}-${p.requestId}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2"
          >
            <span className="font-medium">{nameOf.get(p.requestLineId)}</span>
            <span>
              {p.paidPerUnitBani !== null ? (
                t.rich("previous.paid", { amount: () => <MoneyText bani={p.paidPerUnitBani!} /> })
              ) : (
                <>
                  {p.atLeast ? `${t("from")} ` : null}
                  {t.rich("previous.quoted", { amount: () => <MoneyText bani={p.perUnitBani} /> })}
                </>
              )}
            </span>
            <span className="text-secondary text-text-muted">
              {p.seller}, <DateText value={p.orderedAt.toISOString()} />,{" "}
              <Link
                href={`/procurement/requests/${p.requestId}`}
                className="text-primary hover:underline"
              >
                {p.number}
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** An amount, with "from" while some of the quote's costs aren't known. */
function CostText({ quote, bani }: { quote: QuoteView; bani: bigint }) {
  const t = useTranslations("procurement.quotes");
  if (quote.cost.missing.length === 0) return <MoneyText bani={bani} />;
  return (
    <span>
      {t("from")} <MoneyText bani={bani} />
    </span>
  );
}

/** How a quote's delivered cost is made up. */
function QuoteDetails({
  quote,
  items,
  onOpenChange,
}: {
  quote: QuoteView;
  items: readonly QuoteItem[];
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.quotes");
  const { cost } = quote;
  const imported = quote.supply === "import";
  const known = (label: string, bani: bigint | null) => (bani === null ? [] : [{ label, bani }]);
  /** A sum of costs: left out, not 0,00, when nothing of it is known. */
  const sumOf = (label: string, bani: bigint, parts: readonly (typeof cost.missing)[number][]) =>
    known(label, bani === 0n && parts.some((p) => cost.missing.includes(p)) ? null : bani);
  return (
    <Drawer open onOpenChange={onOpenChange} title={quote.seller} description={t("detailsTitle")}>
      <div className="flex flex-col gap-6">
        <FinancialSummary
          rows={[
            { label: t("parts.goods"), bani: cost.goodsBani },
            ...(imported
              ? [
                  ...sumOf(t("parts.freight"), cost.customsBani - cost.goodsBani, [
                    "toBorder",
                    "insurance",
                  ]),
                  ...sumOf(t("parts.duty"), cost.dutyBani, ["duty"]),
                  ...sumOf(t("parts.procedureFee"), cost.feeBani, ["procedureFee"]),
                  ...known(t("parts.broker"), quote.brokerBani),
                  ...known(t("parts.bank"), quote.bankBani),
                ]
              : []),
            ...known(t("parts.inland"), quote.inlandBani),
            { label: t("parts.vat"), bani: cost.vatBani },
            {
              label: t(cost.missing.length > 0 ? "deliveredAtLeast" : "delivered"),
              bani: cost.totalBani,
              emphasis: true,
            },
          ]}
        />
        {cost.missing.length > 0 ? (
          <p className="text-body text-warning">
            {t("missing", { parts: cost.missing.map((m) => t(`parts.${m}`)).join(", ") })}
          </p>
        ) : null}
        <DescriptionList
          items={[
            {
              label: t("fxRate"),
              value: (
                <span className="numeric">
                  1 {quote.currency} = {trimZeros(quote.fxRate)} lei,{" "}
                  <DateText value={quote.fxDate} />
                </span>
              ),
            },
            {
              label: t("validUntil"),
              value: quote.validUntil ? <DateText value={quote.validUntil} /> : "—",
            },
            ...(quote.link
              ? [
                  {
                    label: t("link"),
                    value: (
                      <a
                        href={quote.link}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="break-all text-primary hover:underline"
                      >
                        {quote.link}
                      </a>
                    ),
                    wide: true,
                  },
                ]
              : []),
            ...(quote.note ? [{ label: t("note"), value: quote.note, wide: true }] : []),
          ]}
        />
        {quote.lines.map((l) => {
          const item = items.find((i) => i.id === l.requestLineId);
          const each = cost.lines.find((c) => c.id === l.requestLineId);
          if (!item) return null;
          return (
            <section key={l.requestLineId} className="flex flex-col gap-3">
              <h3 className="text-label font-medium text-text">{item.name}</h3>
              {l.unitPriceMinor === null || !each ? (
                <p className="text-body text-text-muted">{t("notOffered")}</p>
              ) : (
                <DescriptionList
                  items={[
                    {
                      label: t("unitPrice"),
                      value: `${formatAmount(l.unitPriceMinor)} ${quote.currency}`,
                    },
                    { label: t("toBuy"), value: `${trimZeros(l.quantity)} ${item.unit}` },
                    { label: t("perUnit"), value: <MoneyText bani={each.perUnitBani} /> },
                    { label: t("condition"), value: t(`conditions.${l.condition}`) },
                    ...(l.origin ? [{ label: t("origin"), value: t(`origins.${l.origin}`) }] : []),
                    ...(imported
                      ? [
                          { label: t("tariffCode"), value: l.tariffCode ?? "—" },
                          {
                            label: t("duty"),
                            value: l.dutyBp === null ? t("notSet") : formatPercentBp(l.dutyBp),
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </section>
          );
        })}
      </div>
    </Drawer>
  );
}

/** The dated import rates, and a form to add or correct one. */
function RatesForm({
  rates,
  today,
  action,
  onOpenChange,
}: {
  rates: readonly ImportRate[];
  today: string;
  action: Action;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.quotes");
  const isDuty = (v: Record<string, unknown>) => v.kind === "duty";
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId="import-rate"
      title={t("rates.title")}
      intro={t("rates.intro")}
      schema={setImportRateSchema}
      defaults={{ kind: "duty", tariffCode: "", origin: "", rate: "", effectiveFrom: today }}
      lead={() => (
        <DescriptionList
          items={rates.map((r) => ({
            label: [
              t(`rates.kinds.${r.kind}`),
              r.tariffCode,
              r.origin ? t(`origins.${r.origin}`) : null,
            ]
              .filter(Boolean)
              .join(" · "),
            value: (
              <>
                {formatPercentBp(r.rateBp)} {t("rates.since")} <DateText value={r.effectiveFrom} />
              </>
            ),
          }))}
        />
      )}
      fields={[
        {
          name: "kind",
          label: t("rates.kind"),
          kind: "select",
          required: true,
          options: (["duty", "procedure_fee", "vat"] as const).map((k) => ({
            value: k,
            label: t(`rates.kinds.${k}`),
          })),
        },
        {
          name: "tariffCode",
          label: t("tariffCode"),
          hint: t("rates.tariffHint"),
          required: true,
          when: isDuty,
        },
        {
          name: "origin",
          label: t("origin"),
          kind: "select",
          when: isDuty,
          options: [
            { value: "", label: t("rates.anyOrigin") },
            ...(["china", "eu", "turkey", "other"] as const).map((o) => ({
              value: o,
              label: t(`origins.${o}`),
            })),
          ],
        },
        { name: "rate", label: t("rates.rate"), required: true },
        { name: "effectiveFrom", label: t("rates.from"), kind: "date", required: true },
      ]}
      action={action}
      success={t("rates.saved")}
    />
  );
}
