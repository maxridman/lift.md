/** Shortest whole serial number looked for in free text (usually 6 digits); shorter could be a house. */
export const MIN_SERIAL = 5;

/** Letters and digits only, lower case: "AB-123 45" is "ab12345". The database side folds the same way. */
const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * What in a free text may be a whole serial number: each word that has a digit
 * and is long enough, and the whole text, so "447 105" is found too. At most 20.
 */
export function serialsIn(text: string): string[] {
  const candidates = [text, ...text.split(/\s+/)].map(squash);
  const fits = (s: string) => s.length >= MIN_SERIAL && s.length <= 120 && /\p{N}/u.test(s);
  return [...new Set(candidates.filter(fits))].slice(0, 20);
}
