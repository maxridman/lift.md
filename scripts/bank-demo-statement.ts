import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { isValidIban, normalizeIban } from "../src/platform/iban";
import { DEMO_OWN_IBAN, demoStatementXml } from "./bank/demo-statement";
import { demoRegister } from "./seed/demo-register";

/**
 * `pnpm bank:demo-statement <out.xml> [--account IBAN] [--from YYYY-MM-DD]
 * [--month "noiembrie 2026"] [--scale 1] [--quote SW-2026-00001=1350.00 ...]`: writes a synthetic FinComBank
 * statement whose payers are the demo register's clients (pnpm db:seed).
 * Add the account in Bank Accounts first, then upload the file in Bank
 * Imports. Each --quote adds an exact payment of an approved statement
 * that quotes its number (matched automatically). Fake data only (scripts/bank/demo-statement.ts).
 */
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    account: { type: "string", default: DEMO_OWN_IBAN },
    from: { type: "string", default: "2026-12-07" },
    month: { type: "string", default: "noiembrie 2026" },
    scale: { type: "string", default: "1" },
    quote: { type: "string", multiple: true, default: [] },
  },
});
const out = positionals[0];
if (!out || !isValidIban(values.account)) {
  console.error(
    "usage: pnpm bank:demo-statement <out.xml> [--account <valid IBAN>] [--from YYYY-MM-DD]",
  );
  process.exit(2);
}
const account = normalizeIban(values.account);
const quotes = values.quote.map((q) => {
  const m = /^(SW-\d{4}-\d{1,6})=(\d+)\.(\d{2})$/.exec(q);
  if (!m) {
    console.error(`--quote must look like SW-2026-00001=1350.00, not ${q}`);
    process.exit(2);
  }
  return { number: m[1]!, amountBani: BigInt(m[2]! + m[3]!) };
});
const scale = Number(values.scale);
if (!Number.isInteger(scale) || scale < 1 || scale > 5) {
  console.error("--scale must be a whole number from 1 to 5");
  process.exit(2);
}
const xml = demoStatementXml(demoRegister(scale), {
  accountIban: account,
  from: values.from,
  forMonth: values.month,
  quotes,
});
writeFileSync(out, xml, "utf8");
console.log(`wrote ${xml.split("<ROW ").length - 1} lines for account ${account}`);
