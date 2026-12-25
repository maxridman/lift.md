import {
  codeSortKey,
  elevatorCode,
  kindLetter,
  liftCodeIn,
  liftCodesIn,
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

  it("reads an ID typed with a dash, none, in lower case, or with a space after a capital", () => {
    for (const typed of ["L10001", "l10001", "L-10001", "l-10001", "L 10001"]) {
      expect(liftCodeIn(typed)).toBe("L10001");
    }
  });

  it("leaves ordinary numbers in a message alone", () => {
    for (const text of [
      "de la 10000 lei e 12000",
      "цена 2 х 15000 лей",
      "cablu 2 x 16000 mm",
      "cablu 2 x16000 mm",
      "Нужен кабель, т. 60123",
      "у 12000 лей долг",
      "д. 12345",
      "Дом 5, квартира е\n12000",
      "l 10001",
      "L.10001",
      "Plata factura EBO1234567",
      "+373 69 123 456",
    ]) {
      expect(liftCodeIn(text)).toBeNull();
      expect(withoutLiftCodes(text)).toBe(text.replace(/\s+/g, " ").trim());
    }
  });

  it("lists every ID in a message, in order", () => {
    expect(liftCodesIn("L10001 si P10002, apoi l10001")).toEqual(["L10001", "P10002"]);
    expect(liftCodesIn("costul e 15000, liftul L10003")).toEqual(["L10003"]);
    expect(liftCodesIn("nimic")).toEqual([]);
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
    expect(liftCodeIn("Р10002")).toBe("P10002");
    expect(liftCodeIn("Р 10002")).toBeNull();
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
