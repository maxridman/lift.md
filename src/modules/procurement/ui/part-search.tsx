"use client";

import { ExternalLink, Plus, RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  DateText,
  Drawer,
  EmptyState,
  Field,
  SchemaFormDrawer,
  Select,
  Spinner,
} from "@/ui";

import { type Match, MATCHES } from "../engine/part-search";
import { startPartSearchSchema } from "../schemas";
import type { OfferView, PartSearchView } from "../service/part-search";
import type { QuoteItem } from "./quote-draft";
import { usePartSearch } from "./use-part-search";

/** The make and model of the elevator a request is for. */
export interface LiftKind {
  make: string | null;
  model: string | null;
}

/** What the web search of a request needs (ADR-108); given only to whoever may use it. */
export interface PartSearchProps {
  /** The last search of each item, while its offers are kept. */
  latest: readonly PartSearchView[];
  start: (values: unknown) => Promise<ActionResult<PartSearchView>>;
}

/** What is sent out, seen and changed by the person before it goes. */
export function PartSearchForm({
  requestId,
  items,
  search,
  lift,
  from,
  onStarted,
  onOpenChange,
}: {
  requestId: string;
  items: readonly QuoteItem[];
  search: PartSearchProps;
  /** The elevator the request is for. */
  lift: LiftKind;
  /** An earlier search to repeat. */
  from: PartSearchView | null;
  onStarted: (search: PartSearchView) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.partSearch");
  const partOf = (id: string) => ({
    lineId: id,
    partName: items.find((i) => i.id === id)?.name ?? "",
    partNumber: items.find((i) => i.id === id)?.code ?? "",
  });
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId="part-search"
      title={t("find")}
      intro={t("intro")}
      submitLabel={t("start")}
      schema={startPartSearchSchema}
      defaults={{
        requestId,
        make: lift.make ?? "",
        model: lift.model ?? "",
        note: "",
        ...partOf(items[0]?.id ?? ""),
        ...(from
          ? {
              lineId: from.lineId,
              partName: from.partName,
              partNumber: from.partNumber ?? "",
              make: from.make ?? "",
              model: from.model ?? "",
              note: from.note ?? "",
            }
          : {}),
        again: from !== null,
      }}
      lead={({ values, setValues }) =>
        items.length > 1 ? (
          <Field label={t("item")}>
            {(control) => (
              <Select
                {...control}
                value={String(values.lineId)}
                onChange={(id) => id && setValues(partOf(id))}
                options={items.map((i) => ({ value: i.id, label: i.name }))}
              />
            )}
          </Field>
        ) : null
      }
      fields={[
        { name: "partNumber", label: t("partNumber"), hint: t("partNumberHint") },
        { name: "partName", label: t("partName"), required: true },
        { name: "make", label: t("make"), hint: t("makeHint") },
        { name: "model", label: t("model") },
        { name: "note", label: t("note"), hint: t("noteHint") },
      ]}
      action={search.start}
      onDone={onStarted}
      success={t("opened")}
    />
  );
}

/** What a search found: links and prices as the pages write them, nothing confirmed. */
export function PartSearchResults({
  started,
  item,
  canAdd,
  onAdd,
  onAgain,
  onOpenChange,
}: {
  started: PartSearchView;
  item: QuoteItem | undefined;
  canAdd: boolean;
  onAdd: (offer: OfferView, lineId: string) => void;
  onAgain: (search: PartSearchView) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("procurement.partSearch");
  const { search, tired, lookAgain } = usePartSearch(started);
  const asked = [search.partNumber, search.make, search.model].filter(Boolean).join(", ");
  return (
    <Drawer
      open
      onOpenChange={onOpenChange}
      title={item?.name ?? search.partName}
      description={asked}
      footer={
        search.state !== "pending" && canAdd ? (
          <Button variant="secondary" iconLeft={<RotateCw />} onClick={() => onAgain(search)}>
            {t("again")}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-6" data-guide="part-search.results">
        {search.state === "pending" && !tired ? (
          <div role="status" className="flex items-center gap-3 text-body text-text">
            <Spinner />
            <p>{t("searching")}</p>
          </div>
        ) : null}
        {search.state === "pending" && tired ? (
          <Alert
            tone="info"
            action={
              <Button size="sm" variant="secondary" onClick={lookAgain}>
                {t("lookAgain")}
              </Button>
            }
          >
            {t("slow")}
          </Alert>
        ) : null}
        {search.failure ? <Alert tone="warning" title={t(`failures.${search.failure}`)} /> : null}
        {search.state === "done" ? (
          <>
            <p className="text-secondary text-text-muted">
              {t("searchedOn")} <DateText value={search.createdAt} />
            </p>
            {search.offers.length > 0 ? (
              <Alert tone="info">{t("notConfirmed")}</Alert>
            ) : (
              <EmptyState title={t("nothing")} description={t("nothingHint")} />
            )}
            {MATCHES.map((match) => (
              <OfferGroup
                key={match}
                match={match}
                offers={search.offers.filter((o) => o.match === match)}
                onAdd={canAdd ? (offer) => onAdd(offer, search.lineId) : null}
              />
            ))}
          </>
        ) : null}
      </div>
    </Drawer>
  );
}

function OfferGroup({
  match,
  offers,
  onAdd,
}: {
  match: Match;
  offers: readonly OfferView[];
  onAdd: ((offer: OfferView) => void) | null;
}) {
  const t = useTranslations("procurement.partSearch");
  if (offers.length === 0) return null;
  return (
    <section aria-label={t(`matches.${match}`)} className="flex flex-col gap-2">
      <h3 className="text-label font-medium text-text">
        {t(`matches.${match}`)} ({offers.length})
      </h3>
      <p className="text-secondary text-text-muted">{t(`matchHints.${match}`)}</p>
      <ul className="flex flex-col divide-y divide-border">
        {offers.map((offer) => (
          <OfferRow key={offer.position} offer={offer} onAdd={onAdd} />
        ))}
      </ul>
    </section>
  );
}

function OfferRow({
  offer,
  onAdd,
}: {
  offer: OfferView;
  onAdd: ((offer: OfferView) => void) | null;
}) {
  const t = useTranslations("procurement.partSearch");
  const tq = useTranslations("procurement.quotes");
  const who = [offer.seller, offer.country].filter(Boolean).join(", ");
  return (
    <li className="flex flex-col gap-2 py-3">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text">{offer.priceText ?? t("noPrice")}</span>
        {offer.condition === "unknown" ? null : (
          <Badge>{tq(`conditions.${offer.condition}`)}</Badge>
        )}
        {offer.minQuantity ? (
          <span className="text-secondary text-text-muted">
            {t("minimum", { quantity: offer.minQuantity })}
          </span>
        ) : null}
      </span>
      <a
        href={offer.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="inline-flex items-start gap-1 break-words text-primary hover:underline"
      >
        <span className="min-w-0">
          {offer.title} <span className="text-text-muted">({offer.site})</span>
        </span>
        <ExternalLink aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      </a>
      {who ? <p className="text-secondary text-text-muted">{who}</p> : null}
      {offer.quote ? (
        <blockquote className="border-s-2 border-border ps-3 text-secondary break-words text-text-muted">
          {offer.quote}
        </blockquote>
      ) : null}
      {onAdd ? (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          iconLeft={<Plus />}
          onClick={() => onAdd(offer)}
        >
          {t("add")}
          <span className="sr-only">: {offer.title}</span>
        </Button>
      ) : null}
    </li>
  );
}

/** The last searches of the request's items, so what was found can be opened again. */
export function PartSearchList({
  searches,
  items,
  onOpen,
}: {
  searches: readonly PartSearchView[];
  items: readonly QuoteItem[];
  onOpen: (search: PartSearchView) => void;
}) {
  const t = useTranslations("procurement.partSearch");
  if (searches.length === 0) return null;
  const nameOf = new Map(items.map((i) => [i.id, i.name]));
  return (
    <section aria-label={t("found")} className="flex flex-col gap-2">
      <h3 className="text-body font-medium">{t("found")}</h3>
      <ul className="flex flex-col divide-y divide-border">
        {searches.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="font-medium">{nameOf.get(s.lineId) ?? s.partName}</span>
            <span className="text-secondary text-text-muted">
              {s.state === "done" ? t("offers", { n: s.offers.length }) : t(`states.${s.state}`)},{" "}
              <DateText value={s.createdAt} />
            </span>
            <Button size="sm" variant="ghost" onClick={() => onOpen(s)}>
              {t("view")}
              <span className="sr-only">: {nameOf.get(s.lineId) ?? s.partName}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
