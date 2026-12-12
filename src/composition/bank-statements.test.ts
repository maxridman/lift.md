import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { extractReferences, suggestCategory, summarizeStatement } from "@/modules/bank";

import { statementParsers } from "./index";

/**
 * M3 phases 2 and 3 on the anonymized FinComBank week (88 lines, 7 to 11
 * December 2026): the composed parser reads it, and the references and
 * expense rules find what the real purposes carry.
 */
const bytes = readFileSync(join(process.cwd(), "tests/fixtures/bank/fincombank-week.xml"));

describe("anonymized FinComBank week", () => {
  const parser = statementParsers.find((p) => p.detect(bytes));
  const result = parser?.parse(bytes);
  if (!result?.ok) throw new Error("fixture does not parse");
  const { transactions } = result.statement;

  it("is read by the composed XML parser and totals per day", () => {
    expect(parser?.format).toBe("fincombank_xml");
    const summary = summarizeStatement(transactions);
    expect([summary.creditCount, summary.debitCount]).toEqual([67, 21]);
    expect(summary.days.map((d) => d.day)).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(summary.days.reduce((n, d) => n + d.count, 0)).toBe(88);
  });

  it("finds an e-Factura number in about half of the client payments", () => {
    const credits = transactions.filter((t) => t.direction === "credit");
    const quoting = credits.filter((t) => extractReferences(t.purpose).efactura.length > 0);
    expect(quoting.length).toBeGreaterThanOrEqual(25);
    expect(quoting.length).toBeLessThan(credits.length);
    for (const t of quoting) {
      for (const key of extractReferences(t.purpose).efactura) expect(key).toMatch(/^EB[A-Z]:\d+$/);
    }
    expect(credits.some((t) => extractReferences(t.purpose).contracts.length > 0)).toBe(true);
  });

  it("suggests the bank-fee category for the bank's commissions", () => {
    const fees = transactions.filter(
      (t) =>
        t.direction === "debit" &&
        suggestCategory(t, [{ id: "r", categoryId: "bank_fees", purposeContains: "comision" }]),
    );
    expect(fees.length).toBeGreaterThanOrEqual(3);
    expect(fees.every((t) => !t.counterpartyIban)).toBe(true);
  });
});
