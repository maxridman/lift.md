import { describe, expect, it } from "vitest";

import { loadFixture, MATCHING, NOT_MATCHING } from "../../../../tests/factories/mtender";
import { documentUrl, isOpenForBids, readProcess } from "./process";

describe("readProcess", () => {
  it("reads the process, its tender stage, lots, items, documents and buyer", () => {
    const p = readProcess(loadFixture(MATCHING.openMaintenance));
    expect(p.ocid).toBe("ocds-b3wdp1-MD-1796914483022");
    expect(p.stageIds).toEqual(
      expect.arrayContaining(["ocds-b3wdp1-MD-1796914483022-EV-1796915582510"]),
    );
    expect(p.title).toMatch(/ascensoarelor/);
    expect(p.buyer).toEqual({ name: 'IP Compania "Teleradio-Moldova"', idno: expect.any(String) });
    expect(p.valueBani).toBe(168_333_33n);
    expect(p.currency).toBe("MDL");
    expect(p.cpv).toContain("50750000-7");
    expect(p.mainCpv).toBe("50750000-7");
    expect(p.tenderStatus).toBe("active");
    expect(p.statusDetails).toBe("tendering");
    expect(p.bidDeadline?.toISOString()).toBe("2026-12-23T14:50:12.000Z");
    expect(p.lots.length).toBeGreaterThan(0);
    expect(p.items.length).toBeGreaterThan(0);
    expect(p.documents.every((d) => d.url.startsWith("https://storage.mtender.gov.md/"))).toBe(
      true,
    );
    expect(p.changedAt.toISOString()).toMatch(/^2026-12-/);
  });

  it("takes the stage status over the process status and reads awards", () => {
    const p = readProcess(loadFixture(MATCHING.titleOnly));
    expect(p.mainCpv).toBe("50800000-3");
    expect(p.statusDetails).toBe("awarding");
    expect(p.awards).toEqual([
      expect.objectContaining({
        status: "pending",
        supplierIdno: "1003600126117",
        supplierName: "ÎMS Liftservice",
        valueBani: 141_197_64n,
        lotIds: ["da011371-d25b-42f3-8c80-954d75fe0a22"],
      }),
    ]);
  });

  it("reads a negotiated process without a bid period", () => {
    const p = readProcess(loadFixture(NOT_MATCHING.electrical));
    expect(p.bidDeadline).toBeNull();
    expect(p.mainCpv).toBe("45310000-3");
  });

  it.each([...Object.values(MATCHING), ...Object.values(NOT_MATCHING)])("reads %s", (ocid) => {
    const p = readProcess(loadFixture(ocid));
    expect(p.ocid).toBe(ocid);
    expect(p.title.length).toBeGreaterThan(0);
  });

  it("refuses something that is not a record package", () => {
    expect(() => readProcess({ message: "connect EHOSTUNREACH" })).toThrow();
    expect(() => readProcess({ records: [] })).toThrow();
  });
});

describe("isOpenForBids", () => {
  const p = readProcess(loadFixture(MATCHING.openMaintenance));

  it("is open while the tender stage is tendering and the deadline is ahead", () => {
    expect(isOpenForBids(p, new Date("2026-12-20T00:00:00Z"))).toBe(true);
    expect(isOpenForBids(p, new Date("2026-12-23T14:50:12Z"))).toBe(false);
  });

  it("is closed for an awarded or negotiated process", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    expect(isOpenForBids(readProcess(loadFixture(MATCHING.titleOnly)), now)).toBe(false);
    expect(isOpenForBids(readProcess(loadFixture(NOT_MATCHING.electrical)), now)).toBe(false);
  });
});

describe("documentUrl", () => {
  it("keeps MTender links over https and drops anything else", () => {
    expect(documentUrl("http://storage.mtender.gov.md/get/abc")).toBe(
      "https://storage.mtender.gov.md/get/abc",
    );
    expect(documentUrl("https://auction.mtender.gov.md/x")).toBe(
      "https://auction.mtender.gov.md/x",
    );
    expect(documentUrl("https://mtender.gov.md.evil.example/x")).toBeNull();
    expect(documentUrl("https://evil.example/mtender.gov.md")).toBeNull();
    expect(documentUrl("javascript:alert(1)")).toBeNull();
    expect(documentUrl("https://user:pw@storage.mtender.gov.md/x")).toBeNull();
    expect(documentUrl(`https://storage.mtender.gov.md/${"a".repeat(2000)}`)).toBeNull();
  });
});
