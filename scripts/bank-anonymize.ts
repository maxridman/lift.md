import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { anonymizeFincombankXml, seededRng } from "./bank/anonymize";

/**
 * `pnpm bank:anonymize <real.xml> <fixture.xml>`: writes an anonymized copy of
 * a FinComBank XML export (scripts/bank/anonymize.ts). Prints only counts.
 * The real file must stay outside the repository.
 */
const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: pnpm bank:anonymize <real.xml> <fixture.xml>");
  process.exit(2);
}
const text = new TextDecoder("windows-1251").decode(readFileSync(input));
const result = anonymizeFincombankXml(text, seededRng(randomInt(2 ** 31)));
writeFileSync(output, result, "latin1");
console.log(`wrote ${result.split("<ROW ").length - 1} rows`);
