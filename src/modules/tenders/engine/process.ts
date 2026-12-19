/**
 * One MTender contracting process read from its OCDS record package
 * (`GET public.mtender.gov.md/tenders/<ocid>`, ADR-095). Pure: the worker's
 * adapter fetches the JSON, this turns it into the fields the CRM keeps.
 *
 * A package holds one `compiledRelease` per stage (plan step 1 findings):
 * the process itself (`ocds-b3wdp1-MD-<n>`: title, value, buyer, main CPV),
 * `-PN-` (plan) and the tender stage (`-EV-`, or `-NP-` when negotiated
 * without publication: lots, items, documents, the bid period, awards).
 */
import { z } from "zod";

import { baniFromExternalAmount } from "@/platform/money";

const text = z.string().nullish();
const amount = z.object({ amount: z.number().nullish(), currency: text }).nullish();
const classification = z.object({ scheme: text, id: text }).nullish();
const period = z.object({ startDate: text, endDate: text }).nullish();

const release = z.object({
  ocid: z.string().min(1),
  date: text,
  parties: z
    .array(
      z.object({
        name: text,
        roles: z.array(z.string()).nullish(),
        identifier: z.object({ scheme: text, id: text }).nullish(),
        address: z
          .object({
            addressDetails: z
              .object({ region: z.object({ description: text }).nullish() })
              .nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
  tender: z
    .object({
      title: text,
      description: text,
      status: text,
      statusDetails: text,
      procurementMethodDetails: text,
      value: amount,
      classification,
      tenderPeriod: period,
      enquiryPeriod: period,
      lots: z
        .array(z.object({ id: z.string(), title: text, status: text, value: amount }))
        .nullish(),
      items: z.array(z.object({ description: text, classification, relatedLot: text })).nullish(),
      documents: z
        .array(z.object({ title: text, url: text, documentType: text, datePublished: text }))
        .nullish(),
    })
    .nullish(),
  awards: z
    .array(
      z.object({
        id: text,
        status: text,
        date: text,
        value: amount,
        suppliers: z.array(z.object({ id: text, name: text })).nullish(),
        relatedLots: z.array(z.string()).nullish(),
      }),
    )
    .nullish(),
});

const recordPackage = z.object({
  records: z.array(z.object({ ocid: text, compiledRelease: release })).min(1),
});

type Release = z.infer<typeof release>;

export type TenderLot = {
  id: string;
  title: string;
  status: string | null;
  valueBani: bigint | null;
  currency: string | null;
};

export type TenderItem = { description: string; cpv: string | null; lotId: string | null };

export type TenderDocument = {
  title: string;
  url: string;
  type: string | null;
  publishedAt: Date | null;
};

export type TenderAward = {
  id: string | null;
  status: string | null;
  date: Date | null;
  supplierIdno: string | null;
  supplierName: string | null;
  valueBani: bigint | null;
  currency: string | null;
  lotIds: string[];
};

export type TenderProcess = {
  ocid: string;
  /** Every stage id of the process (plan, tender, negotiation), the process id included. */
  stageIds: string[];
  title: string;
  description: string | null;
  buyer: { name: string; idno: string | null } | null;
  region: string | null;
  valueBani: bigint | null;
  currency: string | null;
  mainCpv: string | null;
  /** Main CPV and every item's CPV, without repeats. */
  cpv: string[];
  procurementMethod: string | null;
  /** The tender stage's status when there is one, else the process's. */
  tenderStatus: string | null;
  statusDetails: string | null;
  bidDeadline: Date | null;
  enquiryDeadline: Date | null;
  publishedAt: Date | null;
  /** The latest stage date: when MTender last changed the process. */
  changedAt: Date;
  lots: TenderLot[];
  items: TenderItem[];
  documents: TenderDocument[];
  awards: TenderAward[];
};

/** A stage id: the process id followed by `-EV-<n>` (tender) or `-NP-<n>` (negotiation). */
const TENDER_STAGE = /-MD-\d+-(EV|NP)-\d+$/;
/** The process itself, with no stage suffix. */
const PROCESS_ID = /^ocds-[a-z0-9]+-MD-\d+$/;
const IDNO_PREFIX = "MD-IDNO-";
const BUYER_ROLES = new Set(["buyer", "procuringEntity"]);

function date(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function money(value: z.infer<typeof amount>): { bani: bigint | null; currency: string | null } {
  if (value?.amount == null) return { bani: null, currency: value?.currency ?? null };
  return { bani: baniFromExternalAmount(value.amount), currency: value.currency ?? null };
}

/** MTender's data links its storage over http; the same host answers on https. */
/** MTender's own hosts; a link elsewhere in the source data is dropped, not shown. */
const DOCUMENT_HOST = /^(?:[a-z0-9-]+\.)*mtender\.gov\.md$/;
const URL_MAX = 2000;

/** The document link over https on an MTender host, or null. */
export function documentUrl(url: string): string | null {
  if (url.length > URL_MAX) return null;
  let parsed: URL;
  try {
    parsed = new URL(url.replace(/^http:\/\//i, "https://"));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  return DOCUMENT_HOST.test(parsed.hostname) ? parsed.href : null;
}

function idno(id: string | null | undefined): string | null {
  if (!id?.startsWith(IDNO_PREFIX)) return null;
  return id.slice(IDNO_PREFIX.length);
}

function buyerParty(main: Release) {
  return (main.parties ?? []).find((p) => (p.roles ?? []).some((r) => BUYER_ROLES.has(r)));
}

function readBuyer(main: Release): TenderProcess["buyer"] {
  const party = buyerParty(main);
  if (!party?.name) return null;
  const id = party.identifier?.scheme === "MD-IDNO" ? (party.identifier.id ?? null) : null;
  return { name: party.name, idno: id };
}

function readAwards(stage: Release | null): TenderAward[] {
  return (stage?.awards ?? []).map((award) => {
    const supplier = award.suppliers?.[0];
    const value = money(award.value);
    return {
      id: award.id ?? null,
      status: award.status ?? null,
      date: date(award.date),
      supplierIdno: idno(supplier?.id),
      supplierName: supplier?.name ?? null,
      valueBani: value.bani,
      currency: value.currency,
      lotIds: award.relatedLots ?? [],
    };
  });
}

function readLots(stage: Release | null): TenderLot[] {
  return (stage?.tender?.lots ?? []).map((lot) => {
    const value = money(lot.value);
    return {
      id: lot.id,
      title: lot.title ?? "",
      status: lot.status ?? null,
      valueBani: value.bani,
      currency: value.currency,
    };
  });
}

function readItems(stage: Release | null): TenderItem[] {
  return (stage?.tender?.items ?? []).map((item) => ({
    description: item.description ?? "",
    cpv: item.classification?.scheme === "CPV" ? (item.classification.id ?? null) : null,
    lotId: item.relatedLot ?? null,
  }));
}

function readDocuments(stage: Release | null): TenderDocument[] {
  return (stage?.tender?.documents ?? []).flatMap((d) => {
    const url = d.url ? documentUrl(d.url) : null;
    return url
      ? [
          {
            title: d.title ?? "",
            url,
            type: d.documentType ?? null,
            publishedAt: date(d.datePublished),
          },
        ]
      : [];
  });
}

/** Throws on anything that is not a record package (MTender sometimes answers 200 with an error object). */
export function readProcess(json: unknown): TenderProcess {
  const releases = recordPackage.parse(json).records.map((r) => r.compiledRelease);
  const main = releases.find((r) => PROCESS_ID.test(r.ocid)) ?? releases[0]!;
  const stage = releases.filter((r) => TENDER_STAGE.test(r.ocid)).at(-1) ?? null;

  const title = main.tender?.title ?? stage?.tender?.title ?? "";
  if (!title) throw new Error(`process ${main.ocid} has no title`);

  const value = money(main.tender?.value);
  const items = readItems(stage);
  const mainCpv = main.tender?.classification?.id ?? null;
  const cpv = [...new Set([mainCpv, ...items.map((i) => i.cpv)].filter((c): c is string => !!c))];
  const changed = releases.map((r) => date(r.date)?.getTime() ?? 0);

  return {
    ocid: main.ocid,
    stageIds: releases.map((r) => r.ocid),
    title,
    description: main.tender?.description ?? null,
    buyer: readBuyer(main),
    region: buyerParty(main)?.address?.addressDetails?.region?.description ?? null,
    valueBani: value.bani,
    currency: value.currency,
    mainCpv,
    cpv,
    procurementMethod: main.tender?.procurementMethodDetails ?? null,
    tenderStatus: stage?.tender?.status ?? main.tender?.status ?? null,
    statusDetails: stage?.tender?.statusDetails ?? main.tender?.statusDetails ?? null,
    bidDeadline: date(stage?.tender?.tenderPeriod?.endDate),
    enquiryDeadline: date(stage?.tender?.enquiryPeriod?.endDate),
    publishedAt: date(stage?.tender?.tenderPeriod?.startDate) ?? date(stage?.date),
    changedAt: new Date(Math.max(0, ...changed)),
    lots: readLots(stage),
    items,
    documents: readDocuments(stage),
    awards: readAwards(stage),
  };
}

/** Bids can be placed: the tender stage is still tendering and its deadline is ahead. */
export function isOpenForBids(process: TenderProcess, now: Date): boolean {
  return (
    process.tenderStatus === "active" &&
    process.statusDetails === "tendering" &&
    process.bidDeadline !== null &&
    process.bidDeadline.getTime() > now.getTime()
  );
}
