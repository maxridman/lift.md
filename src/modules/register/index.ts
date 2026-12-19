/** The register module's public API (docs/ARCHITECTURE.md section 4.2). */
export {
  addBankAccount,
  addContact,
  archiveBankAccount,
  archiveClient,
  archiveContact,
  type ClientWriteResult,
  createClient,
  setPrimaryBankAccount,
  updateClient,
  updateContact,
} from "./service/clients";
export {
  createBuilding,
  createClientWithBuilding,
  createElevator,
  listCodeAreas,
  setBuildingType,
  updateBuilding,
  updateElevator,
} from "./service/buildings";
export {
  clearLocation,
  listMapBuildings,
  lookupMissingPins,
  type MapBuilding,
  markLocationChecked,
  PIN_LOOKUP_REQUESTED,
  PIN_LOOKUP_SUBSCRIBER,
  type PinLookupResult,
  requestPinLookup,
  setLocation,
} from "./service/locations";
export { type MapTileRange, readMapTiles } from "./service/map-tiles";
export { ELEVATOR_PHOTOS, setElevatorPhoto, setElevatorPhotoSchema } from "./service/photos";
export {
  attachElevatorToContract,
  cancelContractUnitEntry,
  createContract,
  endCoverage,
  setMonthlyFee,
  terminateContract,
  updateContract,
} from "./service/contracts";
export {
  type BuildingLabel,
  type ClientDetail,
  type ClientLabel,
  describeBuildings,
  describeClients,
  type ContractLabel,
  describeContracts,
  describeElevators,
  type ElevatorLabel,
  type ClientListRow,
  type ContractDetail,
  type ElevatorDetail,
  type ElevatorListItem,
  getClient,
  getContract,
  getElevator,
  listClients,
  listClientsSchema,
  listClientTable,
  listElevators,
  listElevatorsSchema,
  listElevatorTable,
  REGISTER_TABLE_CAP,
} from "./service/queries";
export {
  AGREEMENT_KIND,
  type AgreementType,
  EQUIPMENT_GROUPS,
  type EquipmentType,
} from "./agreements";
export {
  type BillableContract,
  type BillableUnit,
  type DocumentParties,
  type DocumentRecipients,
  getDocumentParties,
  getDocumentRecipients,
  getBillableUnits,
  getClientReach,
  type ClientReach,
  moldovanE164,
  listUncoveredElevators,
} from "./service/billing";
export * from "./schemas";
export type {
  CompanyLookup,
  GeocodeHit,
  GeocodePrecision,
  GeocodeQuery,
  Geocoder,
  MapTileStore,
  PeriodLock,
  RegisterCompany,
  RegisterCompanyChange,
  RegisterCompanyDetail,
} from "./ports";
export {
  type ClientRegisterChange,
  type ClientRegisterInfo,
  type CompanyDeps,
  type CompanyForForm,
  type CompanyOption,
  browseCompanies,
  companyByIdnoSchema,
  companyForClientForm,
  getClientRegisterInfo,
  getRegisterCompany,
  listClientRegisterChanges,
  lookupCompanies,
  lookupCompaniesSchema,
  type RegisterCompanyView,
  type RegisterDifference,
  updateClientFromRegister,
} from "./service/company";
export type { Deps as RegisterDeps } from "./service/common";
export { checkIdno, isValidIban, normalizeIban, normalizeIdno } from "./engine/identifiers";
export { liftCodeIn, startParamOfCode, withoutLiftCodes } from "./engine/elevator-code";
export {
  type ElevatorMatch,
  findElevatorByCode,
  findElevatorsNear,
  NEAR_RADIUS_M,
  matchElevators,
  type RegisterHit,
  searchRegister,
} from "./service/search";
export { findClientsByPayer, findPayersSchema, type PayerClients } from "./service/payers";
export { type ClientAddressMatch, matchClientsByAddress } from "./service/mail-match";
export { canSeeFees } from "./service/common";
export {
  commitRegisterImport,
  COMMIT_SUBSCRIBER,
  downloadImportFile,
  failImportCommit,
  failImportValidation,
  getImportBatch,
  IMPORT_COMMIT_REQUESTED,
  IMPORT_LIMITS,
  IMPORT_REQUESTED,
  importTemplate,
  type ImportBatchView,
  listImportBatches,
  listImportRows,
  listImportRowsSchema,
  requestImportCommit,
  startRegisterImport,
  validateRegisterImport,
  VALIDATE_SUBSCRIBER,
} from "./service/import";
export { SHEET_ORDER, type SheetKey, TEMPLATE } from "./engine/import-template";
export {
  type ElevatorQr,
  getElevatorQr,
  getElevatorQrLabel,
  issueQrTags,
  MARK_PRINTED_SUBSCRIBER,
  markQrJobPrinted,
  MAX_LABELS,
  printQrLabels,
  printQrLabelsSchema,
  qrLabelsSchema,
  type QrLabelSettings,
  type QrResolution,
  renderQrLabels,
  renderQrLabelsZpl,
  resolveQrToken,
  rotateQrTag,
  rotateQrTagSchema,
} from "./service/qr";
