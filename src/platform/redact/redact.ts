/**
 * Identifiers the model never needs (.claude/rules/security.md: no IDNO,
 * IBAN or contacts to LLM providers), replaced before a text leaves for a provider:
 * Moldovan IBANs, 13-digit IDNO/IDNP (also written in groups), emails,
 * phone numbers, and any other run of 9 or more digits. Names and spoken
 * numbers are not caught; staff are asked not to dictate client data.
 */
export function redactIdentifiers(text: string): string {
  return (
    text
      .replaceAll(/\bMD\d{2}(?:[\s.-]?[A-Z0-9]){20}\b/gi, "[iban]")
      .replaceAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
      .replaceAll(
        /(?:\+|\b00)\d[\d\s().-]{7,16}\d\b|\(?\b0\d{2}\)?[\s./-]{0,2}(?:\d[\s.-]?){5}\d\b/g,
        "[phone]",
      )
      .replaceAll(/\b(?:\d[\s.-]?){12}\d\b/g, "[id]")
      .replaceAll(/\b(?:\d[\s.-]?){8,}\d\b/g, "[number]")
      // A Moldovan number without its first 0: 69 123 456, 22 12 34 56.
      .replaceAll(
        /(?<![\d.,-])[267]\d[\s-]?(?:\d{3}[\s-]?\d{3}|\d{2}(?:[\s-]?\d{2}){2})(?![\d.,-]?\d)/g,
        "[phone]",
      )
  );
}

/** Text safe to store in Postgres: no NUL characters, no broken surrogate pairs. */
export function cleanText(text: string, max: number): string {
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
  return text.replaceAll("\u0000", "").slice(0, max).replaceAll(lone, "\uFFFD");
}
