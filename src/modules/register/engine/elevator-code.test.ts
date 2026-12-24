import {
  codeSortKey,
  elevatorCode,
  kindLetter,
  liftCodeIn,
  startParamOfCode,
  withoutLiftCodes,
} from "./elevator-code";

describe("elevator IDs (kind letter + five digits, ADR-102)", () => {
  it("formats an ID as the kind's letter and the company-wide number", () => {
    expect(elevatorCode({ kind: "passenger_elevator", no: 10001 })).toBe("L10001");
    expect(elevatorCode({ kind: "lifting_platform", no: 10002 })).toBe("P10002");
  });

  it("gives each equipment kind its letter (freight is an elevator too)", () => {
    expect(kindLetter("passenger_elevator")).toBe("L");
    expect(kindLetter("freight_elevator")).toBe("L");
    expect(kindLetter("lifting_platform")).toBe("P");
    expect(kindLetter("escalator")).toBe("E");
    expect(kindLetter("travelator")).toBe("T");
    expect(kindLetter("other")).toBe("X");
  });

  it("reads an ID typed with a separator, none, or in lower case", () => {
    for (const typed of ["L10001", "l10001", "L 10001", "L-10001", "L.10001"]) {
      expect(liftCodeIn(typed)).toBe("L10001");
    }
  });

  it("finds an ID inside a sentence and ignores what only looks close", () => {
    expect(liftCodeIn("Liftul L10001 stă de ieri")).toBe("L10001");
    expect(liftCodeIn("str. Dacia 12, scara 2")).toBeNull();
    expect(liftCodeIn("123456")).toBeNull();
    expect(liftCodeIn("10001")).toBeNull();
    expect(liftCodeIn("AL10001")).toBeNull();
    expect(liftCodeIn("L1000")).toBeNull();
    expect(liftCodeIn("L100011")).toBeNull();
    expect(liftCodeIn("Q10001")).toBeNull();
    expect(liftCodeIn("")).toBeNull();
  });

  it("reads Cyrillic look-alike letters and the Russian keyboard layout", () => {
    expect(liftCodeIn("Р 10002")).toBe("P10002");
    expect(liftCodeIn("эскалатор е10003 стоит")).toBe("E10003");
    expect(liftCodeIn("д10001")).toBe("L10001");
  });

  it("removes IDs from a report and keeps the rest", () => {
    expect(withoutLiftCodes("L10001 nu merge, p10002 la fel")).toBe("nu merge, la fel");
  });

  it("writes an ID as a Telegram start parameter and reads it back", () => {
    expect(startParamOfCode("L10001")).toBe("lift_L10001");
    expect(liftCodeIn("L10001")).toBe("L10001");
  });

  it("sorts by the number, whatever the letter", () => {
    expect(codeSortKey("L10001")).toBe(10001);
    expect(codeSortKey("E10010")).toBeGreaterThan(codeSortKey("P10009"));
    expect(codeSortKey("not a code")).toBe(0);
  });
});
