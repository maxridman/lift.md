/** Easy to read out: no 0/o, 1/l/i. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const GROUPS = 4;
const GROUP = 4;

/** A new password for an external link, four groups of four: about 79 random bits. */
export function newLinkPassword(): string {
  const out: string[] = [];
  while (out.length < GROUPS * GROUP) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // Past the last whole run of the alphabet the first letters would come more often.
      if (byte < 256 - (256 % LETTERS.length)) out.push(LETTERS[byte % LETTERS.length]!);
    }
  }
  return Array.from({ length: GROUPS }, (_, i) =>
    out.slice(i * GROUP, (i + 1) * GROUP).join(""),
  ).join("-");
}
