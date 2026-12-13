import { describe, expect, it } from "vitest";

import { formatAmount } from "@/platform/money";

import { type Forma2Document, forma2Html } from "./forma2";

const doc = (over: Partial<Forma2Document> = {}): Forma2Document => ({
  locale: "ro",
  month: "2026-10",
  number: "SW-2026-00012",
  versionNo: 1,
  issueDate: "2026-10-31",
  supplier: {
    legalName: "SRL „Test”",
    idno: "1003600000001",
    vatCode: "0300001",
    officeAddress: "str. A 1",
    legalAddress: "str. B 2",
    phone: null,
    email: null,
    website: null,
    signerName: "Test S.",
  },
  client: { legalName: "Vibro <script>alert(1)</script> SRL" },
  contract: { number: "668/1", signedOn: "2021-02-04" },
  elevators: [
    {
      id: "e1",
      registrationNo: "9736",
      manufacturer: "ЛП",
      model: "0401K",
      capacityKg: 400,
      stops: 6,
      commissionedOn: "2020-05-01",
      address: "bd. Iuri Gagarin, 10",
    },
  ],
  lines: [
    {
      kind: "service_fee",
      elevatorId: "e1",
      description: "Deservire",
      quantity: "1",
      unit: "lună",
      netBani: 141_769n,
      billableDays: 31,
      daysInMonth: 31,
    },
  ],
  netBani: 141_769n,
  vatBani: 28_354n,
  totalBani: 170_123n,
  vatRateBp: 2000,
  exemptionText: null,
  ...over,
});

describe("forma2Html", () => {
  it("prints the Forma 2 header, the elevator row and the VAT totals", () => {
    const html = forma2Html(doc());
    expect(html).toContain("ACT DE RECEPŢIE A LUCRĂRILOR ÎNDEPLINITE");
    expect(html).toContain("În luna OCTOMBRIE 2026");
    expect(html).toContain("Nr. 668/1 din 04.02.2021");
    expect(html).toMatch(/1\s417,69/u);
    expect(html).toMatch(/TVA 20\s%/u);
    expect(html).toMatch(/1\s701,23/u);
    expect(html).toContain("31.10.2026");
    expect(html).toContain("SW-2026-00012 · v1");
  });

  it("escapes what users typed", () => {
    const html = forma2Html(doc());
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("prints the exemption wording instead of a VAT line, in Russian too", () => {
    const html = forma2Html(
      doc({
        locale: "ru",
        vatBani: 0n,
        totalBani: 141_769n,
        vatRateBp: null,
        exemptionText: "Fără TVA (conform p.16 art.103 din CF RM)",
      }),
    );
    expect(html).toContain("АКТ ПРИЁМКИ ВЫПОЛНЕННЫХ РАБОТ");
    expect(html).toContain("За ОКТЯБРЬ 2026");
    expect(html).toContain("Fără TVA (conform p.16 art.103 din CF RM)");
    expect(html).not.toContain("НДС 20");
  });

  it("shows billable days only when a stop cut the month", () => {
    const line = doc().lines[0]!;
    const html = forma2Html(doc({ lines: [{ ...line, billableDays: 28 }] }));
    expect(html).toContain("28/31");
  });

  it("prints a milestone act: installation work at the building, no month or elevator columns", () => {
    const html = forma2Html(
      doc({
        variant: "milestone",
        siteAddress: "str. Ismail 5, Chișinău",
        elevators: [],
        lines: [
          {
            kind: "project_work",
            elevatorId: null,
            description: "Avans, contract INST-1 (OF-0003)",
            quantity: "1",
            unit: "serv.",
            netBani: 1_000_000n,
            billableDays: null,
            daysInMonth: null,
          },
        ],
        netBani: 1_000_000n,
        vatBani: 200_000n,
        totalBani: 1_200_000n,
      }),
    );
    expect(html).toContain("Lucrări de instalare a ascensoarelor");
    expect(html).toContain("str. Ismail 5, Chișinău");
    expect(html).toContain("Avans, contract INST-1 (OF-0003)");
    expect(html).toContain("Denumirea lucrărilor");
    expect(html).not.toContain("În luna");
    expect(html).not.toContain("Nr. stații");
    expect(html).toContain("TVA 20");
    expect(html).toContain(formatAmount(1_200_000n));
  });
});
