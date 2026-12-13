import { describe, expect, it } from "vitest";

import {
  AUGUSTELIFT,
  type AspRow,
  syntheticCompany,
} from "../../../../tests/factories/asp-register";
import { COMPANY_HEADERS, mapHeaders } from "./parse";
import { type HeaderIndex, toCompanyRecord } from "./row";

const { index } = mapHeaders([...COMPANY_HEADERS]);
const idx = index as HeaderIndex;
const cells = (row: AspRow) => COMPANY_HEADERS.map((h) => row[h] ?? null);

describe("toCompanyRecord", () => {
  it("builds the AUGUSTELIFT record", () => {
    const result = toCompanyRecord(cells(AUGUSTELIFT), idx);
    expect(result.kind).toBe("record");
    if (result.kind !== "record") return;
    const r = result.record;
    expect(r).toMatchObject({
      baseKey: "1003600044662",
      idno: "1003600044662",
      idnoCheckOk: true,
      legacyCode: null,
      nameNorm: "augustelift",
      registeredOn: "2010-03-15",
      liquidatedOn: null,
      status: "active",
      cuatm: "0100",
      warnings: [],
    });
    expect(r.roles).toEqual([
      {
        kind: "administrator",
        personName: "ZAVTUR ALEXEI",
        roleText: "Administrator",
        shareBp: null,
      },
      { kind: "founder", personName: "CARA VIORICA", roleText: null, shareBp: 5000 },
      { kind: "founder", personName: "ZAVTUR ALEXEI", roleText: null, shareBp: 5000 },
    ]);
    expect(r.activities).toEqual([
      { code: "4329", licensed: false },
      { code: "3312", licensed: false },
      { code: "12", licensed: true },
    ]);
    expect(r.rowHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives the same hash for the same cells and a new one when a leader changes", () => {
    const a = toCompanyRecord(cells(AUGUSTELIFT), idx);
    const b = toCompanyRecord(cells(AUGUSTELIFT), idx);
    const c = toCompanyRecord(
      cells({
        ...AUGUSTELIFT,
        "Lista conducătorilor (cu indicarea rolurilor)": "X Y [Lichidator]",
      }),
      idx,
    );
    if (a.kind !== "record" || b.kind !== "record" || c.kind !== "record")
      throw new Error("record");
    expect(a.record.rowHash).toBe(b.record.rowHash);
    expect(c.record.rowHash).not.toBe(a.record.rowHash);
    expect(c.record.status).toBe("in_liquidation");
  });

  it("uses a legacy key for short codes and a hash key without a code", () => {
    const legacy = toCompanyRecord(cells(syntheticCompany(1, { "IDNO/ Cod fiscal": "4021" })), idx);
    const none = toCompanyRecord(cells(syntheticCompany(1, { "IDNO/ Cod fiscal": null })), idx);
    if (legacy.kind !== "record" || none.kind !== "record") throw new Error("record");
    expect(legacy.record.baseKey).toBe("legacy:4021");
    expect(legacy.record.legacyCode).toBe("4021");
    expect(none.record.baseKey).toMatch(/^hash:[0-9a-f]{16}$/);
    expect(none.record.warnings).toContain("no_code");
  });

  it("collects warnings without failing the row", () => {
    const result = toCompanyRecord(
      cells(
        syntheticCompany(2, {
          "IDNO/ Cod fiscal": "1003600044663",
          "Data înregistrării": "sometime",
          "Data lichidării": "31.13.2020",
          "Lista conducătorilor (cu indicarea rolurilor)": "A B [Administrator",
          "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)":
            "colectivul; X (10%)",
        }),
      ),
      idx,
    );
    if (result.kind !== "record") throw new Error("record");
    expect(result.record.warnings).toEqual([
      "idno_check_digit",
      "registered_on_unparsed",
      "liquidated_on_unparsed",
      "leaders_unparsed",
      "founders_unparsed",
    ]);
  });

  it("drops repeated people with the same role", () => {
    const result = toCompanyRecord(
      cells(
        syntheticCompany(3, {
          "Lista conducătorilor (cu indicarea rolurilor)": "A [Administrator], A [Administrator]",
          "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)": "A (50%), A (50%)",
        }),
      ),
      idx,
    );
    if (result.kind !== "record") throw new Error("record");
    expect(result.record.roles).toHaveLength(2);
  });

  it("marks a liquidated company and skips blank or nameless rows", () => {
    const liq = toCompanyRecord(
      cells(syntheticCompany(4, { "Data lichidării": "01.03.2020" })),
      idx,
    );
    if (liq.kind !== "record") throw new Error("record");
    expect(liq.record.status).toBe("liquidated");
    expect(
      toCompanyRecord(
        COMPANY_HEADERS.map(() => null),
        idx,
      ),
    ).toEqual({ kind: "blank" });
    expect(toCompanyRecord(cells({ "IDNO/ Cod fiscal": 5 }), idx)).toEqual({ kind: "no_name" });
  });
});
