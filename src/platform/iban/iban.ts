/*
 * Moldovan IBAN (ISO 13616 mod-97): 24 characters, "MD" + 2 check digits + 20
 * alphanumerics. Pure; shared by the register (client accounts) and the bank
 * module (own accounts, statement counterparties).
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
