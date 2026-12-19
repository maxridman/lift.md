import type {
  DeclineReason,
  ParticipationStatus,
  TenderDecision,
  TenderTab,
} from "../engine/tenders";

/** Serializable views the tenders pages hand to their client screens (bani as strings). */

export const MTENDER_PUBLIC = "https://mtender.gov.md/tenders/";

/** The tender's public page on MTender (the ocid is checked when it is stored). */
export const mtenderUrl = (ocid: string): string => `${MTENDER_PUBLIC}${encodeURIComponent(ocid)}`;

export interface TenderRowView {
  id: string;
  ocid: string;
  title: string;
  buyer: string | null;
  region: string | null;
  valueBani: string | null;
  currency: string | null;
  cpv: string | null;
  bidDeadline: string | null;
  decision: TenderDecision;
  declineReason: DeclineReason | null;
  bidStatus: ParticipationStatus | null;
  lead: string | null;
}

export interface TenderDetailView extends Omit<TenderRowView, "lead"> {
  version: number;
  description: string | null;
  buyerIdno: string | null;
  procurementMethod: string | null;
  sourceStatus: string | null;
  enquiryDeadline: string | null;
  publishedAt: string | null;
  open: boolean;
  matchedCpv: string[];
  matchedKeywords: string[];
  decisionNote: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  lots: { id: string; title: string; valueBani: string | null; currency: string | null }[];
  items: { description: string; cpv: string | null }[];
  documents: { title: string; url: string }[];
  awards: { supplier: string; won: boolean; valueBani: string | null; status: string | null }[];
  platforms: string[];
  participation: {
    version: number;
    status: ParticipationStatus;
    leadUserId: string | null;
    lead: string | null;
    platform: string | null;
    guaranteeBani: string | null;
    guaranteeBank: string | null;
    guaranteeDueOn: string | null;
    submittedOn: string | null;
    suggestedOutcome: "won" | "lost" | null;
    notes: string | null;
    questions: string | null;
    lots: { lotId: string; priceBani: string | null; vatIncluded: boolean }[];
  } | null;
}

export type { TenderTab };
