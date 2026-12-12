import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  checkIdno,
  ibanCheckDigits,
  isValidIban,
  normalizeIban,
  normalizeIdno,
} from "./identifiers";

/** Builds a valid Moldovan IBAN from its 20-character account part. */
function makeIban(bban: string): string {
  return `MD${ibanCheckDigits("MD", bban)}${bban}`;
}
const bbanArb = fc.stringMatching(/^[A-Z0-9]{20}$/);

describe("IBAN (ISO 13616 mod-97, Moldova 24 characters)", () => {
  it("accepts known-good Moldovan IBANs, with spaces and lower case", () => {
    expect(isValidIban("MD24AG000225100013104168")).toBe(true);
    expect(isValidIban("md24 ag00 0225 1000 1310 4168")).toBe(true);
    expect(normalizeIban(" md24 ag00 0225 1000 1310 4168 ")).toBe("MD24AG000225100013104168");
  });

  it("refuses wrong length, wrong country and wrong check digits", () => {
    for (const bad of [
      "",
      "MD24AG00022510001310416",
      "MD24AG0002251000131041689",
      "RO49AAAA1B31007593840000",
      "MD25AG000225100013104168",
      "MD24AG00022510001310416!",
    ]) {
      expect(isValidIban(bad), bad).toBe(false);
    }
  });

  it("property: every generated IBAN is valid; changing one character for another of its kind breaks it", () => {
    // Mod-97 catches every single substitution within digits or within letters
    // (the difference is below 97 and 97 is prime). A digit swapped for a letter
    // changes the length of the numeric form, so it is not always caught
    // (counterexample found by fast-check: "24V4YVD7HT5A0AAAA000", position 10, "X").
    const DIGITS = "0123456789";
    const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    fc.assert(
      fc.property(bbanArb, fc.nat(19), fc.nat(25), (bban, pos, pick) => {
        const iban = makeIban(bban);
        expect(isValidIban(iban)).toBe(true);
        const original = iban[4 + pos]!;
        const pool = DIGITS.includes(original) ? DIGITS : LETTERS;
        const ch = pool[pick % pool.length]!;
        const changed = iban.slice(0, 4 + pos) + ch + iban.slice(5 + pos);
        if (changed !== iban) expect(isValidIban(changed)).toBe(false);
      }),
    );
  });

  it("property: swapping two different adjacent digits breaks it", () => {
    // Guaranteed for digits (97 is prime and divides none of 9, 10^k or a-b);
    // letters become two digits, so not every letter swap is caught.
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{20}$/), fc.nat(18), (bban, pos) => {
        const iban = makeIban(bban);
        const i = 4 + pos;
        if (iban[i] === iban[i + 1]) return;
        const swapped = iban.slice(0, i) + iban[i + 1] + iban[i] + iban.slice(i + 2);
        expect(isValidIban(swapped)).toBe(false);
      }),
    );
  });
});

describe("IDNO (13 digits; check digit is a warning until OQ-07 confirms the rule)", () => {
  it("normalizes spaces and refuses anything but 13 digits", () => {
    expect(normalizeIdno(" 1003 600 012 345 ")).toBe("1003600012345");
    expect(checkIdno("123")).toBe("invalid");
    expect(checkIdno("100360001234a")).toBe("invalid");
  });

  it("reports a check digit mismatch as a warning, not an error", () => {
    const base = "100360001234";
    const good = base + String(idnoCheckDigit(base));
    expect(checkIdno(good)).toBe("ok");
    const bad = base + String((idnoCheckDigit(base) + 1) % 10);
    expect(checkIdno(bad)).toBe("check_digit_mismatch");
  });

  it("property: changing any one of the first 12 digits changes the result to a mismatch", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[0-9]{12}$/),
        fc.nat(11),
        fc.integer({ min: 1, max: 9 }),
        (base, pos, delta) => {
          const good = base + String(idnoCheckDigit(base));
          const digit = (Number(good[pos]) + delta) % 10;
          const changed = good.slice(0, pos) + digit + good.slice(pos + 1);
          // Weights 7, 3 and 1 are all coprime with 10, so a single change is always caught.
          expect(checkIdno(changed)).toBe("check_digit_mismatch");
        },
      ),
    );
  });
});

function idnoCheckDigit(first12: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * weights[i % 3]!;
  return sum % 10;
}
