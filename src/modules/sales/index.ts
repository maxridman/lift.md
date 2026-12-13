/**
 * Public interface of the sales module (docs/ARCHITECTURE.md section 4.2,
 * ADR-059): the sales board of opportunities (a lead is the first column),
 * and from phase 2 vendor specifications, offers and sales contracts.
 */
export {
  createLead,
  getBoard,
  getOpportunity,
  listClientOpportunities,
  listOpportunityHistory,
  markLost,
  moveOpportunity,
  type Opportunity,
  type OpportunityEvent,
  qualifyOpportunity,
  reopenOpportunity,
  updateOpportunity,
} from "./service/opportunities";
export {
  attachSalesFiles,
  cancelSpec,
  hasReceivedSpec,
  listSalesFiles,
  listSpecRequests,
  receiveSpec,
  requestSpec,
  SALES_FILES,
  type SalesFile,
  type SpecRequest,
} from "./service/specs";
export {
  approveOffer,
  type DraftLine,
  draftOffer,
  getOffer,
  listOffers,
  listOffersAwaitingApproval,
  notifyOfferSubmitted,
  type Offer,
  OFFER_APPROVED,
  OFFER_SUBMITTED,
  type OfferAwaitingApproval,
  NOTIFY_SUBMITTED_SUBSCRIBER,
  returnOffer,
  submitOffer,
  updateOfferDraft,
} from "./service/offers";
export type { SupplierDetails, VatPolicy } from "./ports";
export type { MilestoneForBilling } from "./db/offers";
export {
  type OfferPdfOutcome,
  RENDER_OFFER_PDF_SUBSCRIBER,
  renderOfferPdf,
} from "./service/offer-pdf";
export * from "./schemas";
export { checkMilestones, DUE_KINDS, DUE_STAGES, splitByPercent } from "./engine/milestones";
export { priceOffer, VAT_TREATMENTS } from "./engine/offer";
export {
  checkMove,
  isOpen,
  needsClient,
  OPEN_STAGES,
  type OpenStage,
  OPPORTUNITY_SOURCES,
  OPPORTUNITY_STAGES,
  type OpportunitySource,
  type OpportunityStage,
} from "./engine/pipeline";
export {
  CONTRACT_REGISTERED,
  type ContractForProject,
  describeSalesContracts,
  getContractForProject,
  getMilestoneForBilling,
  linkMilestoneStatement,
  listMilestones,
  listSalesContracts,
  markMilestonesDueFor,
  type MilestoneSummary,
  MILESTONES_DUE_SUBSCRIBER,
  registerContract,
  type SalesContractSummary,
  LINK_PROJECT_SUBSCRIBER,
  linkContractProject,
  type SalesContractLink,
  updateMilestones,
} from "./service/contracts";
