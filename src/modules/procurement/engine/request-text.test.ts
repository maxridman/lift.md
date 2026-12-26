import { expect, it } from "vitest";

import { REQUEST_LANGUAGES, requestText, type RequestTextInput } from "./request-text";

const input: RequestTextInput = {
  items: [
    { name: "Placă uși", code: "GCA26800KX1", quantity: "2", unit: "buc" },
    { name: "Cablu", code: null, quantity: "12.5", unit: "m" },
  ],
  make: "Otis",
  model: null,
  safety: false,
};

it("names every item with its number, quantity and a unit understood abroad", () => {
  const text = requestText(input, "en");
  expect(text).toContain("1. Placă uși, part number: GCA26800KX1, quantity: 2 pcs");
  expect(text).toContain("2. Cablu, quantity: 12.5 m");
  expect(text).toContain("For an elevator: Otis.");
  expect(requestText(input, "zh")).toContain("1. Placă uși，配件号：GCA26800KX1，数量：2 件");
});

it("asks for the EU declaration only for safety parts, and leaves out an unknown elevator", () => {
  for (const language of REQUEST_LANGUAGES) {
    expect(requestText(input, language)).not.toContain("2014/33");
    expect(requestText({ ...input, safety: true }, language)).toContain("2014/33");
  }
  expect(requestText({ ...input, make: null }, "ru")).not.toContain("Для лифта");
});
