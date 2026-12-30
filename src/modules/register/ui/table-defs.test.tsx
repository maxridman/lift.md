import { describe, expect, it, vi } from "vitest";

import { parseTableState } from "@/ui";

import {
  clientSortSpec,
  clientTableDef,
  elevatorSortSpec,
  elevatorTableDef,
  sortAndPage,
} from "./table-defs";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const lift = (over: Partial<Parameters<typeof elevatorSortSpec.id>[0]>) => ({
  id: "00000000-0000-7000-8000-000000000001",
  internalCode: "L-000001",
  serialNo: null as string | null,
  dispatcherLink: null as boolean | null,
  dispatcherLinkType: null as string | null,
  ups: null as boolean | null,
  addressLine: "bd. Cuza Vodă 1",
  entrance: "1",
  locality: "Chișinău",
  clientName: "Demo 1",
  kind: "passenger_elevator",
  buildingType: "residential",
  agreementKinds: ["servicing"],
  contractNumber: "S-1",
  monthlyFeeBani: 140000n as bigint | null,
  status: "active",
  contractFileMissing: false,
  draftContract: false,
  ...over,
});

const state = (query: string, def = elevatorTableDef) =>
  parseTableState(new URLSearchParams(query), def);

describe("register table sorting (CRM revision 1, remark 3)", () => {
  const rows = [
    lift({ id: "a", internalCode: "L-000003", monthlyFeeBani: 95000n, agreementKinds: [] }),
    lift({ id: "b", internalCode: "L-000001", monthlyFeeBani: 160000n }),
    lift({
      id: "c",
      internalCode: "L-000002",
      monthlyFeeBani: null,
      agreementKinds: ["installation"],
    }),
  ];

  it("sorts by internal code by default", () => {
    expect(sortAndPage(rows, state(""), elevatorSortSpec).items.map((r) => r.id)).toEqual([
      "b",
      "c",
      "a",
    ]);
  });

  it("sorts by fee both ways, lifts without a fee last", () => {
    expect(sortAndPage(rows, state("sort=fee"), elevatorSortSpec).items.map((r) => r.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(sortAndPage(rows, state("sort=-fee"), elevatorSortSpec).items.map((r) => r.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("sorts by serial number both ways, lifts without one last", () => {
    const serials = [
      lift({ id: "a", serialNo: null }),
      lift({ id: "b", serialNo: "SN-200" }),
      lift({ id: "c", serialNo: "SN-100" }),
    ];
    const ids = (query: string) =>
      sortAndPage(serials, state(query), elevatorSortSpec).items.map((r) => r.id);
    expect(ids("sort=serialNo")).toEqual(["c", "b", "a"]);
    expect(ids("sort=-serialNo")).toEqual(["b", "c", "a"]);
  });

  it("puts maintenance before installation and no contract last", () => {
    expect(
      sortAndPage(rows, state("sort=agreement"), elevatorSortSpec).items.map((r) => r.id),
    ).toEqual(["b", "c", "a"]);
  });

  it("ignores search and filters, which already ran in SQL, and pages with a cursor", () => {
    const first = sortAndPage(rows, state("q=zzz&f.status=active&size=25"), elevatorSortSpec);
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).toBeNull();
  });

  it("sorts clients by elevator count", () => {
    const client = (id: string, elevatorCount: number) => ({
      id,
      legalName: id,
      shortName: null,
      idno: null,
      archived: false,
      buildingCount: 1,
      elevatorCount,
      agreementKinds: [],
      contractFileMissing: false,
      draftContract: false,
    });
    const page = sortAndPage(
      [client("x", 5), client("y", 2), client("z", 9)],
      state("sort=-elevators", clientTableDef),
      clientSortSpec,
    );
    expect(page.items.map((c) => c.id)).toEqual(["z", "x", "y"]);
  });
});
