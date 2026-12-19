import {
  codeSortKey,
  elevatorCode,
  kindLetter,
  liftCodeIn,
  startParamOfCode,
  withoutLiftCodes,
} from "./elevator-code";

describe("elevator codes (area, building number, kind, elevator in building)", () => {
  it("formats a code with spaces between the four parts", () => {
    expect(elevatorCode({ area: "BO", buildingNo: 1234, kind: "passenger_elevator", n: 2 })).toBe(
      "BO 1234 P 2",
    );
    expect(elevatorCode({ area: "CE", buildingNo: 1001, kind: "lifting_platform", n: 1 })).toBe(
      "CE 1001 F 1",
    );
  });

  it("gives each equipment kind its letter", () => {
    expect(kindLetter("passenger_elevator")).toBe("P");
    expect(kindLetter("freight_elevator")).toBe("C");
    expect(kindLetter("lifting_platform")).toBe("F");
    expect(kindLetter("escalator")).toBe("E");
    expect(kindLetter("travelator")).toBe("T");
    expect(kindLetter("other")).toBe("X");
  });

  it("reads a code typed with any separators, none, or in lower case", () => {
    for (const typed of ["BO 1234 P 2", "BO.1234.P.2", "bo1234p2", "Bo-1234-p-2", "bo 1234p2"]) {
      expect(liftCodeIn(typed)).toBe("BO 1234 P 2");
    }
  });

  it("finds a code inside a sentence and ignores what only looks close", () => {
    expect(liftCodeIn("Liftul BO 1234 P 2 stă de ieri")).toBe("BO 1234 P 2");
    expect(liftCodeIn("str. Dacia 12, scara 2")).toBeNull();
    expect(liftCodeIn("123456")).toBeNull();
    expect(liftCodeIn("XBO 1234 P 2")).toBeNull();
    expect(liftCodeIn("BO 123 P 2")).toBeNull();
    expect(liftCodeIn("")).toBeNull();
  });

  it("reads Cyrillic look-alike letters and the Russian keyboard layout", () => {
    expect(liftCodeIn("ВО 1234 Р 2")).toBe("BO 1234 P 2");
    expect(liftCodeIn("лифт се 1001 р 1 стоит")).toBe("CE 1001 P 1");
    expect(liftCodeIn("ищ1234з2")).toBe("BO 1234 P 2");
  });

  it("removes codes from a report and keeps the rest", () => {
    expect(withoutLiftCodes("BO 1234 P 2 nu merge, CE1001P1 la fel")).toBe("nu merge, la fel");
  });

  it("writes a code as a Telegram start parameter and reads it back", () => {
    expect(startParamOfCode("BO 1234 P 2")).toBe("lift_BO1234P2");
    expect(liftCodeIn("BO1234P2")).toBe("BO 1234 P 2");
  });

  it("sorts by building number, then the number in the building", () => {
    expect(codeSortKey("BO 1234 P 2")).toBe(1234002);
    expect(codeSortKey("BO 1234 P 10")).toBeGreaterThan(codeSortKey("CE 1234 F 9"));
    expect(codeSortKey("not a code")).toBe(0);
  });
});
