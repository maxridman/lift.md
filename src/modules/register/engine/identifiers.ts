/*
 * Client identifiers (docs/DATABASE.md section 3). Pure, no I/O.
 * - IBAN: ISO 13616 mod-97; a failed check is an error.
 * - IDNO: 13 digits. The check digit (weights 7, 3, 1 over the first 12
 *   digits, sum mod 10) is the commonly published rule but is not yet
 *   confirmed against real data (OQ-07), so a mismatch is only a warning.
 * Both rules are shared with other modules, so they live in platform.
 */
export { ibanCheckDigits, isValidIban, normalizeIban } from "@/platform/iban";
export { checkIdno, normalizeIdno, type IdnoCheck } from "@/platform/idno";
