import { defineTableState, type FilterValue } from "@/ui";
import { inList, type QuerySpec } from "../data-source";
import { previewMarker } from "../marker";
import type { PreviewClient, PreviewElevator, PreviewIdlePeriod, PreviewStatement } from "./types";

export { previewMarker };

export const elevatorTableDef = defineTableState({
  sortable: ["code", "address", "client", "status", "fee", "nextService", "year"],
  defaultSort: [{ id: "code", desc: false }],
  filters: { status: "multi", city: "multi", manufacturer: "multi", building: "single" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

export const elevatorSpec: QuerySpec<PreviewElevator> = {
  id: (e) => e.id,
  search: (e) => `${e.code} ${e.address} ${e.clientName} ${e.manufacturer} ${e.model}`,
  sort: {
    code: (e) => e.code,
    address: (e) => e.address,
    client: (e) => e.clientName,
    status: (e) => e.status,
    fee: (e) => e.monthlyFeeBani,
    nextService: (e) => e.nextServiceAt,
    year: (e) => e.year,
  },
  filter: {
    status: (e, v) => inList(v, e.status),
    city: (e, v) => inList(v, e.city),
    manufacturer: (e, v) => inList(v, e.manufacturer),
    building: (e, v) => e.buildingType === v,
  },
};

export const clientTableDef = defineTableState({
  sortable: ["name", "idno", "elevators", "fee", "outstanding", "city"],
  defaultSort: [{ id: "name", desc: false }],
  filters: { city: "multi", kind: "multi", contract: "multi", debt: "boolean" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

export const clientSpec: QuerySpec<PreviewClient> = {
  id: (c) => c.id,
  search: (c) => `${c.name} ${c.idno} ${c.address} ${c.contactName}`,
  sort: {
    name: (c) => c.name,
    idno: (c) => c.idno,
    elevators: (c) => c.elevatorCount,
    fee: (c) => c.monthlyFeeBani,
    outstanding: (c) => c.outstandingBani,
    city: (c) => c.city,
  },
  filter: {
    city: (c, v) => inList(v, c.city),
    kind: (c, v) => inList(v, c.kind),
    contract: (c, v) => inList(v, c.contractStatus),
    debt: (c, v: FilterValue) => (v === true ? c.outstandingBani > 0 : c.outstandingBani === 0),
  },
};

export const statementTableDef = defineTableState({
  sortable: ["number", "client", "total", "outstanding", "due"],
  defaultSort: [{ id: "number", desc: true }],
  filters: { status: "multi", payment: "multi", period: "single" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

export const statementSpec: QuerySpec<PreviewStatement> = {
  id: (s) => s.id,
  search: (s) => `${s.number} ${s.clientName}`,
  sort: {
    number: (s) => s.number,
    client: (s) => s.clientName,
    total: (s) => s.totalBani,
    outstanding: (s) => s.totalBani - s.paidBani,
    due: (s) => s.dueDate,
  },
  filter: {
    status: (s, v) => inList(v, s.status),
    payment: (s, v) => inList(v, s.payment),
    period: (s, v) => s.period === v,
  },
};

export const idleTableDef = defineTableState({
  sortable: ["from", "elevator", "status", "impact"],
  defaultSort: [{ id: "from", desc: true }],
  filters: { status: "multi", reason: "multi" },
  pageSizes: [25, 50],
  defaultPageSize: 25,
});

export const idleSpec: QuerySpec<PreviewIdlePeriod> = {
  id: (p) => p.id,
  search: (p) => `${p.elevatorCode} ${p.address} ${p.clientName}`,
  sort: {
    from: (p) => p.from,
    elevator: (p) => p.elevatorCode,
    status: (p) => p.status,
    impact: (p) => p.feeImpactBani,
  },
  filter: {
    status: (p, v) => inList(v, p.status),
    reason: (p, v) => inList(v, p.reason),
  },
};
