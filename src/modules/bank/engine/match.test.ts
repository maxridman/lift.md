import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { ENGINE_VERSION, matchCredit, type MatchInput, type OpenStatement } from "./match";

const st = (
  id: string,
  clientId: string,
  outstanding: bigint,
  over: Partial<OpenStatement> = {},
): OpenStatement => ({
  id,
  clientId,
  number: null,
  efacturaKey: null,
  invoiceId: null,
  periodMonth: "2026-11-01",
  outstandingBani: outstanding,
  ...over,
});

const A1 = st("s-a1", "A", 100_000n, {
  efacturaKey: "EBO:111",
  number: "SW-2026-00001",
  periodMonth: "2026-10-01",
});
const A2 = st("s-a2", "A", 120_000n, { efacturaKey: "EBO:112", number: "SW-2026-00002" });
const B1 = st("s-b1", "B", 50_000n, { efacturaKey: "EBO:211" });

function input(over: Partial<MatchInput>): MatchInput {
  return {
    amountBani: 100_000n,
    purpose: "",
    payers: { byIban: [], byIdno: [], byContract: [] },
    referenced: [],
    openByClient: { A: [A1, A2], B: [B1] },
    ...over,
  };
}

describe("matchCredit", () => {
  it("R1: one client's invoice quoted with exactly what it owes is matched automatically", () => {
    expect(
      matchCredit(
        input({
          purpose: "conform facturii EBO111",
          referenced: [A1],
          payers: { byIban: ["A"], byIdno: ["A"], byContract: [] },
        }),
      ),
    ).toEqual({
      kind: "auto",
      rule: "R1",
      clientId: "A",
      plan: [{ statementId: "s-a1", amountBani: 100_000n }],
    });
  });

  it("R1 also for an unknown payer and for two invoices of one client paid together", () => {
    expect(matchCredit(input({ purpose: "EBO111", referenced: [A1] })).kind).toBe("auto");
    expect(
      matchCredit(input({ amountBani: 220_000n, purpose: "EBO111 EBO112", referenced: [A1, A2] })),
    ).toMatchObject({ kind: "auto", plan: [{ statementId: "s-a1" }, { statementId: "s-a2" }] });
  });

  it("never matches automatically when the payer is a different known client", () => {
    const r = matchCredit(
      input({
        purpose: "EBO111",
        referenced: [A1],
        payers: { byIban: ["B"], byIdno: [], byContract: [] },
      }),
    );
    expect(r.kind).toBe("suggest");
    if (r.kind !== "suggest") return;
    expect(r.suggestions.map((s) => [s.rule, s.clientId])).toEqual([
      ["R2", "A"],
      ["R3", "B"],
    ]);
  });

  it("R2: a quoted invoice with another amount is suggested, quoted statements first", () => {
    const r = matchCredit(input({ amountBani: 150_000n, purpose: "EBO112", referenced: [A2] }));
    expect(r).toEqual({
      kind: "suggest",
      suggestions: [
        {
          rule: "R2",
          clientId: "A",
          plan: [
            { statementId: "s-a2", amountBani: 120_000n },
            { statementId: "s-a1", amountBani: 30_000n },
          ],
        },
      ],
    });
  });

  it("R2 never auto-matches with invoices of two clients quoted", () => {
    const r = matchCredit(
      input({ amountBani: 150_000n, purpose: "EBO111 EBO211", referenced: [A1, B1] }),
    );
    expect(r.kind).toBe("suggest");
    if (r.kind === "suggest") expect(r.suggestions.map((s) => s.clientId)).toEqual(["A", "B"]);
  });

  it("R3: a known payer paying exactly one statement, or the oldest ones, is suggested", () => {
    const payers = { byIban: ["A"], byIdno: ["A"], byContract: [] };
    expect(matchCredit(input({ amountBani: 120_000n, payers }))).toEqual({
      kind: "suggest",
      suggestions: [
        { rule: "R3", clientId: "A", plan: [{ statementId: "s-a2", amountBani: 120_000n }] },
      ],
    });
    expect(matchCredit(input({ amountBani: 220_000n, payers }))).toMatchObject({
      suggestions: [{ plan: [{ statementId: "s-a1" }, { statementId: "s-a2" }] }],
    });
  });

  describe("an invoice over several acts, one per address", () => {
    const old = st("s-1", "C", 10_000n, { periodMonth: "2026-10-01", invoiceId: "i-1" });
    const one = st("s-2", "C", 60_000n, { invoiceId: "i-2" });
    const two = st("s-3", "C", 30_000n, { invoiceId: "i-2" });
    const openByClient = { C: [two, old, one] };

    it("R3: its exact total pays its acts, not the older debt", () => {
      const payers = { byIban: ["C"], byIdno: [], byContract: [] };
      expect(matchCredit(input({ amountBani: 90_000n, payers, openByClient }))).toMatchObject({
        suggestions: [{ rule: "R3", plan: [{ statementId: "s-2" }, { statementId: "s-3" }] }],
      });
    });

    it("R2: one act quoted with the invoice's total pays the invoice's other acts next", () => {
      const r = matchCredit(input({ amountBani: 90_000n, referenced: [two], openByClient }));
      expect(r).toMatchObject({
        suggestions: [
          {
            rule: "R2",
            plan: [
              { statementId: "s-3", amountBani: 30_000n },
              { statementId: "s-2", amountBani: 60_000n },
            ],
          },
        ],
      });
    });
  });

  it("R3: any other amount from a known payer is suggested as the client's credit", () => {
    const r = matchCredit(
      input({ amountBani: 7_000n, payers: { byIban: ["A"], byIdno: [], byContract: [] } }),
    );
    expect(r).toEqual({ kind: "suggest", suggestions: [{ rule: "R3", clientId: "A", plan: [] }] });
  });

  it("R3: IBAN and IDNO naming different clients gives one suggestion each, the client named by both first", () => {
    const r = matchCredit(
      input({ amountBani: 7_000n, payers: { byIban: ["B", "A"], byIdno: ["A"], byContract: [] } }),
    );
    expect(r.kind === "suggest" && r.suggestions.map((s) => s.clientId)).toEqual(["A", "B"]);
  });

  it("R3: a contract number identifies the client when nothing else does", () => {
    const r = matchCredit(
      input({ amountBani: 100_000n, payers: { byIban: [], byIdno: [], byContract: ["A"] } }),
    );
    expect(r).toMatchObject({ kind: "suggest", suggestions: [{ rule: "R3", clientId: "A" }] });
  });

  it("R4: nothing known goes to the unmatched queue", () => {
    expect(matchCredit(input({ purpose: "plata pentru servicii" }))).toEqual({ kind: "none" });
  });

  it("is versioned", () => {
    expect(ENGINE_VERSION).toMatch(/^bank-match-\d+$/);
  });

  it("never auto-matches 1 ban off, and never plans more than the amount or what is owed", () => {
    fc.assert(
      fc.property(
        fc.array(fc.bigInt({ min: 1n, max: 10_000_000n }), { minLength: 1, maxLength: 5 }),
        fc.bigInt({ min: 1n, max: 60_000_000n }),
        fc.boolean(),
        (owed, amount, quote) => {
          const open = owed.map((o, i) => st(`s${i}`, "A", o, { efacturaKey: `EBO:${i}` }));
          const r = matchCredit({
            amountBani: amount,
            purpose: quote ? "EBO0" : "",
            payers: { byIban: ["A"], byIdno: [], byContract: [] },
            referenced: quote ? [open[0]!] : [],
            openByClient: { A: open },
          });
          if (r.kind === "auto") expect(amount).toBe(open[0]!.outstandingBani);
          const plans =
            r.kind === "auto"
              ? [r.plan]
              : r.kind === "suggest"
                ? r.suggestions.map((s) => s.plan)
                : [];
          for (const plan of plans) {
            const total = plan.reduce((sum, p) => sum + p.amountBani, 0n);
            expect(total <= amount).toBe(true);
            for (const p of plan) {
              const s = open.find((o) => o.id === p.statementId)!;
              expect(p.amountBani > 0n && p.amountBani <= s.outstandingBani).toBe(true);
            }
          }
          const off = matchCredit({
            amountBani: open[0]!.outstandingBani + 1n,
            purpose: "EBO0",
            payers: { byIban: [], byIdno: [], byContract: [] },
            referenced: [open[0]!],
            openByClient: { A: open },
          });
          expect(off.kind).not.toBe("auto");
        },
      ),
    );
  });
});
