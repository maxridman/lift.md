/**
 * An act within its month: a contract and one of its addresses (ADR-115).
 * Without an address it covers the whole contract, as acts did before.
 */
export const actKey = (contractId: string, buildingId: string | null) =>
  `${contractId}:${buildingId ?? ""}`;
