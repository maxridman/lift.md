import { sortByLabel } from "./sort-options";

describe("sortByLabel", () => {
  it("orders by label, ignoring case and accents, and keeps the input", () => {
    const input = [
      { value: "s", label: "Șef Deservire" },
      { value: "a", label: "Administrator" },
      { value: "c", label: "contabilitate" },
    ];
    expect(sortByLabel(input).map((o) => o.value)).toEqual(["a", "c", "s"]);
    expect(input[0]?.value).toBe("s");
  });

  it("orders Cyrillic labels", () => {
    const out = sortByLabel([{ label: "Юрист" }, { label: "Бухгалтерия" }, { label: "Монтаж" }]);
    expect(out.map((o) => o.label)).toEqual(["Бухгалтерия", "Монтаж", "Юрист"]);
  });
});
