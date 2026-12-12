/*
 * Client identifiers (docs/DATABASE.md section 3). Pure, no I/O.
 * - IBAN: ISO 13616 mod-97; Moldovan IBANs are 24 characters, "MD" + 2 check
 *   digits + 20 alphanumerics. A failed check is an error.
 * - IDNO: 13 digits. The check digit (weights 7, 3, 1 over the first 12
 *   digits, sum mod 10) is the commonly published rule but is not yet
 *   confirmed against real data (OQ-07), so a mismatch is only a warning.
 */
const MD_IBAN = /^MD[0-9]{2}[A-Z0-9]{20}$/;

export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

function mod97(digits: string): number {
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest;
}

function toDigits(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    out += code >= 65 && code <= 90 ? String(code - 55) : ch;
  }
  return out;
}

/** Two check digits for a country code and account part (for tests and fixtures). */
export function ibanCheckDigits(country: string, bban: string): string {
  const check = 98 - mod97(toDigits(`${bban}${country}00`));
  return String(check).padStart(2, "0");
}

/** A Moldovan IBAN with valid check digits (input may have spaces or lower case). */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!MD_IBAN.test(iban)) return false;
  return mod97(toDigits(iban.slice(4) + iban.slice(0, 4))) === 1;
}

export function normalizeIdno(raw: string): string {
  return raw.replace(/\s+/g, "");
}

export type IdnoCheck = "ok" | "check_digit_mismatch" | "invalid";

const IDNO_WEIGHTS = [7, 3, 1] as const;

export function checkIdno(raw: string): IdnoCheck {
  const idno = normalizeIdno(raw);
  if (!/^[0-9]{13}$/.test(idno)) return "invalid";
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(idno[i]) * IDNO_WEIGHTS[i % 3]!;
  return sum % 10 === Number(idno[12]) ? "ok" : "check_digit_mismatch";
}
