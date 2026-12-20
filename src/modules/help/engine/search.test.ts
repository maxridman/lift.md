import { describe, expect, it } from "vitest";

import type { HelpArticleText } from "./article";
import { foldText, queryTerms, scoreArticle } from "./search";

const text: HelpArticleText = {
  title: "Panoul Ascensoarelor",
  purpose: "Starea fiecărui ascensor și opririle lunii.",
  access: ["Șeful serviciului confirmă opririle."],
  screen: [{ label: "Lună", text: "Alege luna." }],
  howTo: [{ title: "Scoate din funcțiune", steps: ["Deschide ascensorul."] }],
};

describe("help search", () => {
  it("folds case and diacritics, also ё", () => {
    expect(foldText("Șeful ĂÎÂ Ёлка")).toBe("seful aia елка");
  });

  it("splits a query into words", () => {
    expect(queryTerms("  opriri, LUNA ")).toEqual(["opriri", "luna"]);
  });

  it("needs every word and ranks title hits higher", () => {
    expect(scoreArticle(text, queryTerms("seful"))).toBe(1);
    expect(scoreArticle(text, queryTerms("panoul"))).toBe(3);
    expect(scoreArticle(text, queryTerms("panoul factura"))).toBe(0);
    expect(scoreArticle(text, [])).toBe(0);
  });
});
