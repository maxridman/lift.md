import { describe, expect, it } from "vitest";

import { fincombankXml } from "../../src/integrations/bankfeed/file/fincombank-xml";
import { extractReferences } from "../../src/modules/bank";
import { isValidIban } from "../../src/platform/iban";
import { demoRegister } from "../seed/demo-register";
import { DEMO_OWN_IBAN, demoStatementXml } from "./demo-statement";

const register = demoRegister(1);
const opts = { accountIban: DEMO_OWN_IBAN, from: "2026-12-14", forMonth: "noiembrie 2026" };
const xml = demoStatementXml(register, opts);
const parsed = fincombankXml.parse(new TextEncoder().encode(xml));

describe("demoStatementXml", () => {
  it("is a statement the real parser accepts, for the given account and week", () => {
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.statement).toMatchObject({
      accountIban: DEMO_OWN_IBAN,
      from: "2026-12-14",
      to: "2026-12-18",
    });
    const tx = parsed.statement.transactions;
    expect(tx.filter((t) => t.direction === "credit")).toHaveLength(24);
    expect(tx.filter((t) => t.direction === "debit")).toHaveLength(4);
    expect(new Set(tx.map((t) => t.externalId)).size).toBe(tx.length);
    expect(tx.every((t) => t.amountBani > 0n)).toBe(true);
    expect(tx.every((t) => isValidIban(t.counterpartyIban!))).toBe(true);
  });

  it("uses demo clients' fiscal codes and contract numbers, and none for unknown payers", () => {
    if (!parsed.ok) throw new Error("not parsed");
    const idnos = new Set(register.clients.map((c) => String(c.idno)));
    const credits = parsed.statement.transactions.filter((t) => t.direction === "credit");
    expect(credits.filter((t) => idnos.has(t.counterpartyIdno!))).toHaveLength(21);
    expect(extractReferences(credits[0]!.purpose).contracts).toEqual(["DEMO/S-0001"]);
  });

  it("adds exact payments quoting approved statement numbers", () => {
    const quoted = fincombankXml.parse(
      new TextEncoder().encode(
        demoStatementXml(register, {
          ...opts,
          quotes: [{ number: "SW-2026-00007", amountBani: 135_000n }],
        }),
      ),
    );
    if (!quoted.ok) throw new Error("not parsed");
    const line = quoted.statement.transactions.find((t) => t.purpose?.includes("SW-2026-00007"))!;
    expect(line).toMatchObject({ direction: "credit", amountBani: 135_000n });
    expect(extractReferences(line.purpose).statements).toHaveLength(1);
  });

  it("gives the same bytes for the same input", () => {
    expect(demoStatementXml(register, opts)).toBe(xml);
  });

  it("refuses an impossible first day", () => {
    expect(() => demoStatementXml(register, { ...opts, from: "2026-02-31" })).toThrow("not a date");
  });

  it("refuses a register too small for the story", () => {
    expect(() =>
      demoStatementXml({ ...register, clients: register.clients.slice(0, 5) }, opts),
    ).toThrow();
  });
});
