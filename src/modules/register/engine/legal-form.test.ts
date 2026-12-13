import { describe, expect, it } from "vitest";

import { sameText, shortLegalForm } from "./legal-form";

describe("shortLegalForm", () => {
  it.each([
    ["Societate cu răspundere limitată", "SRL"],
    ["SOCIETATEA CU RASPUNDRE LIMITATA", "SRL"],
    ["Societate pe acţiuni", "SA"],
    ["Întreprindere individuală", "ÎI"],
    ["Întreprinzător individual", "ÎI"],
    ["Gospodărie ţărănească (de fermier)", "GȚ"],
    ["Întreprindere de stat", "ÎS"],
    ["Întreprindere municipală", "ÎM"],
    ["Asociaţia proprietarilor din condominiu", "APC"],
    ["Asociaţie obştească", "AO"],
    ["Cooperativă de producţie", "CP"],
    ["Societate în nume colectiv", "SNC"],
    ["Societate în comandită", "SC"],
  ])("%s is %s", (form, short) => {
    expect(shortLegalForm(form)).toBe(short);
  });

  it("keeps a short unknown form and drops a long one", () => {
    expect(shortLegalForm("  ONG ")).toBe("ONG");
    expect(shortLegalForm("Instituţie privată de învăţământ superior")).toBeNull();
    expect(shortLegalForm(null)).toBeNull();
    expect(shortLegalForm("")).toBeNull();
  });
});

describe("sameText", () => {
  it("ignores spaces and case, not letters", () => {
    expect(sameText("mun. Chişinău,  str. Test 1", "MUN. CHIŞINĂU, str. Test 1")).toBe(true);
    expect(sameText("str. Test 1", "str. Test 2")).toBe(false);
    expect(sameText(null, "")).toBe(true);
  });
});
