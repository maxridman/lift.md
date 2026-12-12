/**
 * Password rules (ADR-041, Max 2026-12-12): 8 to 128 characters, at least one
 * capital and one lowercase Latin letter and one digit, and only printable
 * Latin ASCII (letters, digits, space, punctuation). Pure: shared by the
 * set-password form and the Better Auth hook that enforces it on the server.
 */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export type PasswordRule = "tooShort" | "tooLong" | "upper" | "lower" | "digit" | "latin";

const NOT_LATIN = /[^\x20-\x7E]/g;

/** The rules `password` breaks, in a stable order; empty when it is acceptable. */
export function checkPassword(password: string): PasswordRule[] {
  const broken: PasswordRule[] = [];
  if (password.length < PASSWORD_MIN) broken.push("tooShort");
  if (password.length > PASSWORD_MAX) broken.push("tooLong");
  if (!/[A-Z]/.test(password)) broken.push("upper");
  if (!/[a-z]/.test(password)) broken.push("lower");
  if (!/[0-9]/.test(password)) broken.push("digit");
  if (new RegExp(NOT_LATIN.source).test(password)) broken.push("latin");
  return broken;
}

/** Removes what a password may not hold, e.g. Cyrillic typed on the wrong keyboard layout. */
export function latinOnly(value: string): string {
  return value.replace(NOT_LATIN, "");
}
