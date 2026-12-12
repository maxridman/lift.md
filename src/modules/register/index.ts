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
  createElevator,
  setBuildingType,
  updateBuilding,
  updateElevator,
} from "./service/buildings";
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
  type ClientDetail,
  type ContractDetail,
  type ElevatorDetail,
  type ElevatorListItem,
  getClient,
  getContract,
  getElevator,
  listClients,
  listClientsSchema,
  listElevators,
  listElevatorsSchema,
} from "./service/queries";
export * from "./schemas";
export { checkIdno, isValidIban, normalizeIban, normalizeIdno } from "./engine/identifiers";
export { type RegisterHit, searchRegister } from "./service/search";
export { canSeeFees } from "./service/common";
