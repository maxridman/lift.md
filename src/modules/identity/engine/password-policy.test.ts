import { describe, expect, it } from "vitest";

import { checkPassword, latinOnly, PASSWORD_MIN } from "./password-policy";

describe("password policy (ADR-041)", () => {
  it("accepts 8 characters with a capital, a lowercase letter and a digit", () => {
    expect(PASSWORD_MIN).toBe(8);
    expect(checkPassword("Abcdefg1")).toEqual([]);
  });

  it("names every rule a password breaks", () => {
    expect(checkPassword("Abcde1")).toEqual(["tooShort"]);
    expect(checkPassword("abcdefg1")).toEqual(["upper"]);
    expect(checkPassword("ABCDEFG1")).toEqual(["lower"]);
    expect(checkPassword("Abcdefgh")).toEqual(["digit"]);
    expect(checkPassword("Abcdefg1Абв")).toEqual(["latin"]);
    expect(checkPassword("A1" + "b".repeat(127))).toEqual(["tooLong"]);
  });

  it("allows spaces and ASCII punctuation", () => {
    expect(checkPassword("Correct horse 7!")).toEqual([]);
  });

  it("drops every character outside printable Latin ASCII", () => {
    expect(latinOnly("Parolа1Б ok")).toBe("Parol1 ok");
    expect(latinOnly("ăîșțâ")).toBe("");
    expect(latinOnly("Abc\tdef")).toBe("Abcdef");
  });
});
