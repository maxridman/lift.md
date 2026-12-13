import { liftCodeIn, matchWords } from "./match-words";

describe("lift matching words", () => {
  it("keeps meaningful words and house numbers", () => {
    expect(matchWords("Liftul de pe str. Ismail 15 nu merge")).toEqual(["ismail", "15"]);
    expect(matchWords("Лифт на ул. Пушкина 5 стоит")).toEqual(["пушкина"]);
    expect(matchWords("")).toEqual([]);
    expect(
      matchWords(
        "a b c d e f g h i j k l m n o p q r s t u v w x y z aaa bbb ccc ddd eee fff ggg hhh iii",
      ),
    ).toHaveLength(8);
  });

  it("finds lift codes", () => {
    expect(liftCodeIn("L-000123 door noise")).toBe("L-000123");
    expect(liftCodeIn("liftul l 42 oprit")).toBe("L-000042");
    expect(liftCodeIn("see L123")).toBe("L-000123");
    expect(liftCodeIn("Ismail 15")).toBeNull();
    expect(liftCodeIn("hotel")).toBeNull();
  });
});
