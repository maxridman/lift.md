import { describe, expect, it } from "vitest";

import { suggestCategory } from "./expense-rules";

const rules = [
  { id: "r-text", categoryId: "fees", purposeContains: "comision" },
  { id: "r-idno", categoryId: "taxes", counterpartyIdno: "1006601000037" },
  { id: "r-iban", categoryId: "rent", counterpartyIban: "MD24AG000000000000000002" },
];

describe("suggestCategory", () => {
  it("prefers the counterparty IBAN, then the IDNO, then the purpose text", () => {
    expect(
      suggestCategory(
        {
          counterpartyIban: "MD24AG000000000000000002",
          counterpartyIdno: "1006601000037",
          purpose: "comision",
        },
        rules,
      ),
    ).toEqual({ categoryId: "rent", ruleId: "r-iban" });
    expect(
      suggestCategory({ counterpartyIdno: "1006601000037", purpose: "Comision" }, rules),
    ).toEqual({
      categoryId: "taxes",
      ruleId: "r-idno",
    });
    expect(suggestCategory({ purpose: "COMISION pentru transfer" }, rules)).toEqual({
      categoryId: "fees",
      ruleId: "r-text",
    });
    expect(suggestCategory({ purpose: "salariu" }, rules)).toBeNull();
    expect(suggestCategory({}, rules)).toBeNull();
  });
});
