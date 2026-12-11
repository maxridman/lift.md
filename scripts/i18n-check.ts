/**
 * i18n parity check (docs/TESTING.md section 7): ro, ru and en have the same
 * keys and placeholders, and Russian plurals cover one/few/many/other.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

type Messages = { [key: string]: string | Messages };

const LOCALES = ["ro", "ru", "en"] as const;
const REFERENCE = "ro";

function flatten(messages: Messages, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(messages)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(full, value);
    else for (const [k, v] of flatten(value, full)) out.set(k, v);
  }
  return out;
}

/** Top-level ICU argument names, e.g. {name} or {count, plural, ...}. */
function placeholders(message: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    const char = message[i];
    if (char === "{") {
      if (depth === 0) {
        const match = /^\{\s*([A-Za-z_][\w]*)/.exec(message.slice(i));
        if (match?.[1]) names.add(match[1]);
      }
      depth++;
    } else if (char === "}") depth = Math.max(0, depth - 1);
  }
  return [...names].sort();
}

function pluralCategories(message: string): string[] | undefined {
  if (!/,\s*plural\s*,/.test(message)) return undefined;
  return [...message.matchAll(/(?:^|[\s,}])(zero|one|two|few|many|other)\s*\{/g)].map(
    (match) => match[1] as string,
  );
}

export function checkMessages(byLocale: Record<string, Messages>): string[] {
  const problems: string[] = [];
  const reference = flatten(byLocale[REFERENCE] ?? {});
  for (const locale of Object.keys(byLocale)) {
    const flat = flatten(byLocale[locale] ?? {});
    if (locale !== REFERENCE) {
      for (const key of reference.keys())
        if (!flat.has(key)) problems.push(`${locale}: missing key ${key}`);
      for (const key of flat.keys())
        if (!reference.has(key)) problems.push(`${locale}: extra key ${key}`);
      for (const [key, message] of flat) {
        const expected = reference.get(key);
        if (expected === undefined) continue;
        const a = placeholders(message).join(",");
        const b = placeholders(expected).join(",");
        if (a !== b)
          problems.push(
            `${locale}: placeholders of ${key} differ from ${REFERENCE} ({${a}} vs {${b}})`,
          );
      }
    }
    if (locale === "ru") {
      for (const [key, message] of flat) {
        const categories = pluralCategories(message);
        if (!categories) continue;
        const missing = ["one", "few", "many", "other"].filter((c) => !categories.includes(c));
        if (missing.length) problems.push(`ru: plural in ${key} lacks ${missing.join(", ")}`);
      }
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const read = (file: string) =>
    JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../messages", file), "utf8"),
    ) as Messages;
  // App messages and the dev-only preview messages (ADR-030) are checked as one set per locale.
  const byLocale = Object.fromEntries(
    LOCALES.map((locale) => [
      locale,
      { ...read(`${locale}.json`), ...read(`preview/${locale}.json`) },
    ]),
  );
  const problems = checkMessages(byLocale);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`i18n: ${LOCALES.join(", ")} are in sync`);
}
