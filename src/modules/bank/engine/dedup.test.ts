import { describe, expect, it } from "vitest";

import type { NormalizedBankTransaction } from "../ports";
import { dedupHash, summarizeStatement } from "./dedup";

const IBAN = "MD24FT000000000000000001";
const tx = (over: Partial<NormalizedBankTransaction> = {}): NormalizedBankTransaction => ({
  bookingDate: "2026-12-11",
  direction: "credit",
  amountBani: 100_000n,
  currency: "MDL",
  counterpartyIban: "MD24AG000000000000000002",
  purpose: "Plata  pentru servicii",
  documentNumber: "17",
  raw: {},
  ...over,
});

describe("dedupHash", () => {
  it("is the bank line id when there is one, whatever else the format says", () => {
    const a = dedupHash(IBAN, tx({ externalId: "26000001" }));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(dedupHash(IBAN, tx({ externalId: "26000001", purpose: "other" }))).toBe(a);
    expect(dedupHash(IBAN, tx({ externalId: "26000002" }))).not.toBe(a);
    expect(dedupHash("MD24FT000000000000000009", tx({ externalId: "26000001" }))).not.toBe(a);
  });

  it("without an id, keeps two equal payments with different document numbers apart", () => {
    const a = dedupHash(IBAN, tx());
    expect(dedupHash(IBAN, tx({ purpose: " plata pentru  SERVICII " }))).toBe(a);
    expect(dedupHash(IBAN, tx({ documentNumber: "18" }))).not.toBe(a);
    expect(dedupHash(IBAN, tx({ direction: "debit" }))).not.toBe(a);
    expect(dedupHash(IBAN, tx({ amountBani: 100_001n }))).not.toBe(a);
  });
});

describe("summarizeStatement", () => {
  it("totals by direction and by day", () => {
    const s = summarizeStatement([
      tx({ amountBani: 100n }),
      tx({ amountBani: 50n, direction: "debit" }),
      tx({ amountBani: 7n, bookingDate: "2026-12-10" }),
    ]);
    expect(s).toEqual({
      creditCount: 2,
      creditTotalBani: 107n,
      debitCount: 1,
      debitTotalBani: 50n,
      days: [
        { day: "2026-12-10", creditBani: 7n, debitBani: 0n, count: 1 },
        { day: "2026-12-11", creditBani: 100n, debitBani: 50n, count: 2 },
      ],
    });
  });
});
