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
export * from "./schemas";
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
