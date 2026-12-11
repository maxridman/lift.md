export type City = "chisinau" | "balti";
export type BuildingType = "residential" | "commercial";
export type ElevatorStatus = "active" | "idle" | "decommissioned";

export interface PreviewClient {
  id: string;
  name: string;
  /** "ascp" = condominium association, "srl" = company, "ip" = public institution. */
  kind: "ascp" | "srl" | "ip";
  idno: string;
  iban: string;
  bank: string;
  city: City;
  address: string;
  contactName: string;
  phone: string;
  email: string;
  buildingType: BuildingType;
  elevatorCount: number;
  monthlyFeeBani: number;
  outstandingBani: number;
  overdueBani: number;
  contractStatus: "draft" | "active" | "terminated";
  contractNo: string;
  contractFrom: string;
  createdAt: string;
}

export interface PreviewElevator {
  id: string;
  code: string;
  clientId: string;
  clientName: string;
  city: City;
  address: string;
  entrance: number;
  buildingType: BuildingType;
  manufacturer: string;
  model: string;
  capacityKg: number;
  stops: number;
  year: number;
  status: ElevatorStatus;
  monthlyFeeBani: number;
  lastServiceAt: string;
  nextServiceAt: string;
  technician: string;
  idleDaysThisMonth: number;
}

export interface PreviewIdlePeriod {
  id: string;
  elevatorId: string;
  elevatorCode: string;
  address: string;
  clientName: string;
  from: string;
  to: string | null;
  reason: "repair" | "parts" | "power" | "client" | "inspection";
  status: "reported" | "confirmed" | "rejected";
  reportedBy: string;
  reportedAt: string;
  feeImpactBani: number;
}

export interface PreviewVisit {
  id: string;
  elevatorId: string;
  elevatorCode: string;
  address: string;
  at: string;
  kind: "maintenance" | "repair" | "emergency" | "inspection";
  technician: string;
  note: string;
}

export interface PreviewPartRequest {
  id: string;
  elevatorId: string;
  elevatorCode: string;
  part: string;
  qty: number;
  status: "requested" | "approved" | "rejected";
  unitPriceBani: number | null;
  requestedBy: string;
  requestedAt: string;
}

export interface PreviewStatement {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
  period: string;
  issueDate: string;
  dueDate: string;
  netBani: number;
  vatBani: number;
  totalBani: number;
  paidBani: number;
  status: "draft" | "approved" | "uploaded" | "signed" | "delivered" | "rejected";
  payment: "unpaid" | "partial" | "paid" | "overdue";
  efactura: "pending" | "in_flight" | "draft_created" | "signed" | "rejected";
  version: number;
}
