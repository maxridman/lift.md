/** A phone number in E.164: "+", a country code that is not 0, 7 to 15 digits in all. */
export const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Moldova's country code; a Moldovan national number has 8 digits and starts with 2 to 9. */
const MOLDOVA = "373";

/**
 * A phone as people type it, in E.164, or null when it isn't one. Pure and
 * client-safe. Spaces, brackets, dots and dashes are dropped. A number with
 * "+" or "00" is international; a Moldovan number written the local way
 * ("068 822 822", "68822822" or "37368822822") gets +373 (Max 2026-12-29).
 */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s().-]/g, "");
  let e164: string;
  if (/^\+[0-9]+$/.test(digits)) e164 = digits;
  else if (/^00[0-9]+$/.test(digits)) e164 = `+${digits.slice(2)}`;
  else if (new RegExp(`^${MOLDOVA}[0-9]{8}$`).test(digits)) e164 = `+${digits}`;
  else if (/^0[0-9]{8}$/.test(digits)) e164 = `+${MOLDOVA}${digits.slice(1)}`;
  else if (/^[2-9][0-9]{7}$/.test(digits)) e164 = `+${MOLDOVA}${digits}`;
  else return null;
  // "+373 (0) 68 822 822": the local trunk 0 never follows the country code.
  e164 = e164.replace(new RegExp(`^\\+${MOLDOVA}0(?=[0-9]{8}$)`), `+${MOLDOVA}`);
  return E164.test(e164) ? e164 : null;
}
