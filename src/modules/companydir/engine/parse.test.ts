import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  COMPANY_HEADERS,
  lookupColumns,
  toActivityCode,
  cellText,
  deriveStatus,
  mapHeaders,
  parseCodeList,
  parseCompanyCode,
  parseFounders,
  parseLeaders,
  parseRegisterDate,
  parseSnapshotTitle,
  percentToBasisPoints,
} from "./parse";

describe("headers and snapshot date", () => {
  it("maps all 11 headers, ignoring case, cedilla or comma diacritics and spacing", () => {
    const cells = COMPANY_HEADERS.map((h) =>
      h.replace("ţ", "ț").replace("IDNO/ Cod", "IDNO/Cod").toUpperCase(),
    );
    const { index, missing } = mapHeaders(["", ...cells]);
    expect(missing).toEqual([]);
    expect(index["IDNO/ Cod fiscal"]).toBe(1);
    expect(index["Data lichidării"]).toBe(11);
  });

  it("reports renamed or missing headers", () => {
    const cells = COMPANY_HEADERS.filter((h) => h !== "Adresa");
    expect(mapHeaders([...cells, 42]).missing).toEqual(["Adresa"]);
  });

  it("reads the snapshot date from the title row", () => {
    expect(parseSnapshotTitle("Lista ... starea pînă la 07.12.2026")).toBe("2026-12-07");
    expect(parseSnapshotTitle("starea pînă la 31.02.2026")).toBeNull();
    expect(parseSnapshotTitle(null)).toBeNull();
    expect(parseSnapshotTitle("no date")).toBeNull();
  });
});

describe("cells", () => {
  it("parses register dates from Excel dates and text", () => {
    expect(parseRegisterDate(new Date(Date.UTC(2003, 5, 17)))).toBe("2003-06-17");
    expect(parseRegisterDate("17.06.2003")).toBe("2003-06-17");
    expect(parseRegisterDate("2003-06-17")).toBe("2003-06-17");
    expect(parseRegisterDate("1.2.2003")).toBe("2003-02-01");
    expect(parseRegisterDate("32.01.2003")).toBeNull();
    expect(parseRegisterDate(new Date(Number.NaN))).toBeNull();
    expect(parseRegisterDate("")).toBeNull();
    expect(parseRegisterDate(12345)).toBeNull();
  });

  it("trims text cells and treats blanks as empty", () => {
    expect(cellText("  x ")).toBe("x");
    expect(cellText("   ")).toBeNull();
    expect(cellText(undefined)).toBeNull();
    expect(cellText(12)).toBe("12");
  });

  it("reads the AUGUSTELIFT IDNO from a number or text", () => {
    expect(parseCompanyCode(1003600044662)).toEqual({
      kind: "idno",
      idno: "1003600044662",
      checkDigitOk: true,
    });
    expect(parseCompanyCode(" 1003600044662 ")).toMatchObject({ kind: "idno" });
  });

  it("keeps an IDNO with a wrong check digit, flagged", () => {
    expect(parseCompanyCode("1003600044663")).toEqual({
      kind: "idno",
      idno: "1003600044663",
      checkDigitOk: false,
    });
  });

  it("treats short codes as legacy and anything else as no code", () => {
    expect(parseCompanyCode(4021)).toEqual({ kind: "legacy", code: "4021" });
    expect(parseCompanyCode("0123456")).toEqual({ kind: "legacy", code: "0123456" });
    expect(parseCompanyCode("")).toEqual({ kind: "none" });
    expect(parseCompanyCode("12345678901234")).toEqual({ kind: "none" });
    expect(parseCompanyCode("12A")).toEqual({ kind: "none" });
    expect(parseCompanyCode(-5)).toEqual({ kind: "none" });
    expect(parseCompanyCode(1.5)).toEqual({ kind: "none" });
    expect(parseCompanyCode(null)).toEqual({ kind: "none" });
  });
});

describe("parseLeaders", () => {
  it("parses the AUGUSTELIFT leader", () => {
    expect(parseLeaders("ZAVTUR ALEXEI [Administrator]")).toEqual({
      leaders: [{ name: "ZAVTUR ALEXEI", role: "administrator", roleText: "Administrator" }],
      unparsed: false,
    });
  });

  it("maps every known role", () => {
    const { leaders, unparsed } = parseLeaders(
      "A B [Lichidator], C D [Administrator al procesului de insolvabilitate], E F [Administrator provizoriu], G H [Comisia]",
    );
    expect(unparsed).toBe(false);
    expect(leaders.map((l) => l.role)).toEqual([
      "liquidator",
      "insolvency_administrator",
      "provisional_administrator",
      "other",
    ]);
    expect(leaders[3]!.roleText).toBe("Comisia");
  });

  it("keeps the good entries when one has a broken bracket", () => {
    const { leaders, unparsed } = parseLeaders("POPA ION [Administrator, RUSU ANA [Lichidator]");
    expect(leaders).toEqual([{ name: "RUSU ANA", role: "liquidator", roleText: "Lichidator" }]);
    expect(unparsed).toBe(true);
  });

  it("treats empty cells and 'Datele lipsesc' as no leaders", () => {
    expect(parseLeaders(null)).toEqual({ leaders: [], unparsed: false });
    expect(parseLeaders("Datele lipsesc")).toEqual({ leaders: [], unparsed: false });
    expect(parseLeaders("Datele lipsesc [Datele lipsesc]")).toEqual({
      leaders: [],
      unparsed: false,
    });
  });

  it("never throws on any text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (s) => {
        expect(() => parseLeaders(s)).not.toThrow();
      }),
    );
  });
});

describe("parseFounders", () => {
  it("parses the AUGUSTELIFT founders into basis points", () => {
    expect(parseFounders("CARA VIORICA (50,00%), ZAVTUR ALEXEI (50,00%)")).toEqual({
      founders: [
        { name: "CARA VIORICA", shareBp: 5000 },
        { name: "ZAVTUR ALEXEI", shareBp: 5000 },
      ],
      unparsed: false,
    });
  });

  it("flags free text it can't read, keeping what it can", () => {
    const { founders, unparsed } = parseFounders(
      "Colectivul de muncă al întreprinderii; asociați: POPA ION (10%)",
    );
    expect(unparsed).toBe(true);
    expect(founders.at(-1)?.shareBp).toBe(1000);
  });

  it("flags a share over 100 %", () => {
    expect(parseFounders("X (150%)")).toEqual({
      founders: [{ name: "X", shareBp: null }],
      unparsed: true,
    });
  });

  it("reads names without shares, the most common form in the real file", () => {
    expect(parseFounders("CARA VIORICA, ZAVTUR ALEXEI")).toEqual({
      founders: [
        { name: "CARA VIORICA", shareBp: null },
        { name: "ZAVTUR ALEXEI", shareBp: null },
      ],
      unparsed: false,
    });
    expect(parseFounders("A; B, C").unparsed).toBe(true);
  });

  it("treats empty cells as no founders", () => {
    expect(parseFounders("")).toEqual({ founders: [], unparsed: false });
  });
});

describe("percentToBasisPoints", () => {
  it.each([
    ["50,00", 5000],
    ["100", 10_000],
    ["12.5", 1250],
    ["33,333", 3333],
    ["33,335", 3334],
    ["0,01", 1],
    ["100,01", null],
    ["abc", null],
  ])("%s -> %s", (text, bp) => {
    expect(percentToBasisPoints(text)).toBe(bp);
  });

  it("always returns an integer between 0 and 10000 or null", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999 }), fc.stringMatching(/^\d{0,4}$/), (i, f) => {
        const bp = percentToBasisPoints(f === "" ? String(i) : `${i},${f}`);
        if (bp !== null) {
          expect(Number.isInteger(bp)).toBe(true);
          expect(bp).toBeGreaterThanOrEqual(0);
          expect(bp).toBeLessThanOrEqual(10_000);
        }
      }),
    );
  });
});

describe("activities and status", () => {
  it("splits code lists and drops repeats", () => {
    expect(parseCodeList("43.29, 33.12; 43.29,")).toEqual(["43.29", "33.12"]);
    expect(parseCodeList(null)).toEqual([]);
  });

  it("derives the status in the documented order", () => {
    const admin = { name: "A", role: "administrator", roleText: "Administrator" } as const;
    const liq = { name: "B", role: "liquidator", roleText: "Lichidator" } as const;
    const ins = {
      name: "C",
      role: "insolvency_administrator",
      roleText: "Administrator al procesului de insolvabilitate",
    } as const;
    const prov = {
      name: "D",
      role: "provisional_administrator",
      roleText: "Administrator provizoriu",
    } as const;
    expect(deriveStatus(null, [admin])).toBe("active");
    expect(deriveStatus(null, [])).toBe("active");
    expect(deriveStatus(null, [admin, liq])).toBe("in_liquidation");
    expect(deriveStatus(null, [liq, ins])).toBe("insolvent");
    expect(deriveStatus(null, [prov])).toBe("insolvent");
    expect(deriveStatus("2020-01-01", [ins])).toBe("liquidated");
  });
});

describe("lookup sheets", () => {
  it("finds the columns of both lookup sheets by header", () => {
    const unlicensed = lookupColumns(
      ["ID", "Denumire", "Cod CAEM", "Versiunea CAEM\n(1 - CAEM; 2 - CAEM rev.2)"],
      false,
    );
    expect(unlicensed).toEqual({ code: 2, name: 1, version: 3 });
    expect(toActivityCode([1, "Agricultură", "01", 2], unlicensed!, false)).toEqual({
      licensed: false,
      code: "01",
      version: 2,
      name: "Agricultură",
    });
    const licensed = lookupColumns(["ID", "Denumire"], true);
    expect(licensed).toEqual({ code: 0, name: 1, version: null });
    expect(toActivityCode([55, "Audit"], licensed!, true)).toEqual({
      licensed: true,
      code: "55",
      version: 0,
      name: "Audit",
    });
  });

  it("refuses a renamed header and skips incomplete rows", () => {
    expect(lookupColumns(["Cod", "Nume"], false)).toBeNull();
    const cols = { code: 2, name: 1, version: 3 };
    expect(toActivityCode([1, null, "01", 2], cols, false)).toBeNull();
    expect(toActivityCode([1, "X", "01", "v"], cols, false)?.version).toBe(0);
  });
});
