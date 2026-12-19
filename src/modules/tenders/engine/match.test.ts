import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { loadFixture, MATCHING, NOT_MATCHING } from "../../../../tests/factories/mtender";
import { compileRules, cpvPrefix, DEFAULT_RULES, foldText, matchProcess } from "./match";
import { readProcess, type TenderProcess } from "./process";

const rules = compileRules(DEFAULT_RULES);

function base(over: Partial<TenderProcess> = {}): TenderProcess {
  return {
    ...readProcess(loadFixture(NOT_MATCHING.electrical)),
    title: "Lucrări diverse",
    description: null,
    cpv: [],
    mainCpv: null,
    lots: [],
    items: [],
    ...over,
  };
}

describe("matchProcess on recorded MTender processes", () => {
  it.each(Object.entries(MATCHING))("keeps %s", (_name, ocid) => {
    expect(matchProcess(readProcess(loadFixture(ocid)), rules).matched).toBe(true);
  });

  it.each(Object.entries(NOT_MATCHING))("drops %s", (_name, ocid) => {
    expect(matchProcess(readProcess(loadFixture(ocid)), rules)).toEqual({
      matched: false,
      cpv: [],
      keywords: [],
    });
  });

  it("says why: the CPV code and the keyword", () => {
    expect(matchProcess(readProcess(loadFixture(MATCHING.openMaintenance)), rules)).toMatchObject({
      matched: true,
      cpv: ["50750000-7"],
      keywords: expect.arrayContaining(["ascensoar*"]),
    });
    expect(matchProcess(readProcess(loadFixture(MATCHING.titleOnly)), rules)).toMatchObject({
      cpv: [],
      keywords: ["ascensoar*"],
    });
    expect(matchProcess(readProcess(loadFixture(MATCHING.russian)), rules).keywords).toEqual([
      "лифт*",
    ]);
  });
});

describe("keywords", () => {
  it.each([
    ["Scări rulante pentru centrul comercial", true],
    ["Scari rulante, mentenanta", true],
    ["Mentenanța travelatorului din aeroport", true],
    ["Платформа подъемная для маломобильных граждан", true],
    ["Подъёмная платформа для инвалидов", true],
    ["Repararea LIFTULUI din blocul 3", true],
    ["Эскалатор, техническое обслуживание", true],
    ["Platformă elevatoare pentru persoane cu dizabilități", true],
    ["Butoane de alarmă: liftier", false],
    ["Электростеклоподъемники и кондиционер", false],
    ["Servicii de liftare a mărfurilor", false],
  ])("%s -> %s", (title, expected) => {
    expect(matchProcess(base({ title }), rules).matched).toBe(expected);
  });

  it("reads lot titles and item descriptions, not lot descriptions or parties", () => {
    const lots = [
      { id: "1", title: "Lotul 2: ascensor bloc B", status: null, valueBani: null, currency: null },
    ];
    expect(matchProcess(base({ lots }), rules).matched).toBe(true);
    const items = [{ description: "Verificare ascensor AP-320", cpv: null, lotId: null }];
    expect(matchProcess(base({ items }), rules).matched).toBe(true);
    expect(
      matchProcess(base({ buyer: { name: "ÎMS Liftservice", idno: null } }), rules).matched,
    ).toBe(false);
  });

  it("folds case, diacritics and both forms of ș and ț, and ё", () => {
    expect(foldText("ŞCOALA Țurcan Подъёмник")).toBe("scoala turcan подъемник");
  });
});

describe("CPV codes", () => {
  it.each([
    ["42416000-6", "42416"],
    ["50750000-7", "5075"],
    ["42419500", "424195"],
    ["45313210-9", "4531321"],
    ["45000000-7", "45"],
  ])("%s covers %s", (code, prefix) => {
    expect(cpvPrefix(code)).toBe(prefix);
  });

  it("refuses a malformed code", () => {
    expect(() => cpvPrefix("4241")).toThrow();
    expect(() => cpvPrefix("abcdefgh")).toThrow();
  });

  it("matches every code under a listed parent and none outside", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999 }), (n) => {
        const child = `42416${String(n).padStart(3, "0")}-1`;
        expect(matchProcess(base({ cpv: [child] }), rules).cpv).toEqual([child]);
        const outside = `42417${String(n).padStart(3, "0")}-1`;
        expect(matchProcess(base({ cpv: [outside] }), rules).matched).toBe(false);
      }),
    );
  });

  it("does not take 45310000 (electrical works) for 45313000 (lift installation)", () => {
    expect(matchProcess(base({ cpv: ["45310000-3"] }), rules).matched).toBe(false);
    expect(matchProcess(base({ cpv: ["45313100-5"] }), rules).matched).toBe(true);
  });

  it("ignores switched-off rules", () => {
    const none = compileRules({ cpv: [], keywords: [] });
    expect(matchProcess(readProcess(loadFixture(MATCHING.openMaintenance)), none).matched).toBe(
      false,
    );
  });
});
