import { foldRo, liftCodeIn, matchWords } from "./match-words";

describe("lift matching words", () => {
  it("keeps meaningful words and house numbers", () => {
    expect(matchWords("Liftul de pe str. Ismail 15 nu merge")).toEqual(["ismail", "15"]);
    expect(matchWords("Лифт на ул. Пушкина 5 стоит")).toEqual(["пушкина", "5"]);
    expect(matchWords("5 7")).toEqual([]);
    expect(matchWords("")).toEqual([]);
    expect(
      matchWords(
        "a b c d e f g h i j k l m n o p q r s t u v w x y z aaa bbb ccc ddd eee fff ggg hhh iii",
      ),
    ).toHaveLength(8);
  });

  it("folds Romanian diacritics and keeps a 1-digit house or entrance number", () => {
    expect(matchWords("Cuza voda 1 scara 1 stationeaza")).toEqual(["cuza", "voda", "1"]);
    expect(matchWords("bd. Cuza Vodă 1, Ștefan cel Mare")).toEqual([
      "cuza",
      "voda",
      "1",
      "stefan",
      "cel",
      "mare",
    ]);
    expect(matchWords("Liftul staționează")).toEqual([]);
    expect(foldRo("Ăâîșşțţ й")).toBe("Aaisstt й");
  });

  it("finds lift codes", () => {
    expect(liftCodeIn("L-000123 door noise")).toBe("L-000123");
    expect(liftCodeIn("liftul l 42 oprit")).toBe("L-000042");
    expect(liftCodeIn("see L123")).toBe("L-000123");
    expect(liftCodeIn("Ismail 15")).toBeNull();
    expect(liftCodeIn("hotel")).toBeNull();
  });
});
