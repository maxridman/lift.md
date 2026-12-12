import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { foldText, normalizeCompanyName, stripLegalForm } from "./normalize";

describe("normalizeCompanyName", () => {
  it.each([
    ['Societatea cu Răspundere Limitată "AUGUSTELIFT"', "augustelift"],
    ['SOCIETATEA CU RASPUNDRE LIMITATA "CONSCORD"', "conscord"],
    ['Societatea cu Răspundere Limitată "CONSCORD"', "conscord"],
    ["Augustelift SRL", "augustelift"],
    ['"AUGUSTELIFT" S.R.L.', "augustelift"],
    ["S.A. Moldtelecom", "moldtelecom"],
    ["Întreprinderea Individuală «Popescu Ion»", "popescu ion"],
    ["Gospodăria Ţărănească de fermier Ionescu", "ionescu"],
    ['Общество с ограниченной ответственностью "Августелифт"', "avgustelift"],
    ['ООО "Лифт Сервис"', "lift servis"],
    ['Societatea cu Responsabilitate Limitată "BETA"', "beta"],
    ["Societatea Comercială LIFTCOM S.R.L.", "liftcom"],
    ["Întreprinzător Individual Rusu Ana", "rusu ana"],
    ["Întreprinderea cu Capital Străin ORANGE MOLDOVA", "orange moldova"],
    ["Întreprinderea Mixtă Moldo-Română Gamma", "moldo romana gamma"],
  ])("%s -> %s", (raw, expected) => {
    expect(normalizeCompanyName(raw)).toBe(expected);
  });

  it("folds both cedilla and comma forms of ş/ș and ţ/ț", () => {
    expect(foldText("Ştefan Ţurcan")).toBe(foldText("Ștefan Țurcan"));
    expect(foldText("Ștefan Țurcan")).toBe("stefan turcan");
  });

  it("keeps a name that is only a legal-form word", () => {
    expect(stripLegalForm("firma")).toBe("firma");
    expect(normalizeCompanyName("SRL")).toBe("srl");
  });

  it("removes short forms only at the start or the end", () => {
    expect(normalizeCompanyName("Casa SA Nord")).toBe("casa sa nord");
  });

  it("drops stray symbols from the source", () => {
    expect(normalizeCompanyName("Ђ Lift-Nord, SRL")).toBe("lift nord");
  });

  it("is idempotent", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const once = normalizeCompanyName(s);
        expect(normalizeCompanyName(once)).toBe(once);
      }),
    );
  });

  it("only produces lower-case text with single spaces", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const out = foldText(s);
        expect(out).not.toMatch(/\s{2,}|^\s|\s$/);
        expect(out).toBe(out.toLocaleLowerCase("ro"));
      }),
    );
  });
});
