import { describe, expect, it } from "vitest";

import { formatMoney } from "@/platform/money";

import { renderDocumentEmail } from "./documents";

const data = {
  company: { name: "SRL „Test Lift”", email: "office@example.test", phone: null },
  client: "Asociația Test",
  period: { kind: "month", month: "2026-11" },
  statements: [
    { number: "SW-2026-00001", totalBani: "123456" },
    { number: "SW-2026-00002", totalBani: "100" },
  ],
  invoice: { reference: "AAA 123", totalBani: "123556", dueDate: "2026-12-20" },
  reference: "2026-11",
};

describe("renderDocumentEmail", () => {
  it("lists the statements and the invoice in Romanian, replies to the company", () => {
    const mail = renderDocumentEmail("billing.documents", "ro", data);
    expect(mail.subject).toBe("Acte de lucrări, Noiembrie 2026 — SRL „Test Lift”");
    expect(mail.text).toContain("2 acte de lucrări pentru Noiembrie 2026");
    expect(mail.text).toContain(`- Actul SW-2026-00001: ${formatMoney(123456n)}`);
    expect(mail.text).toContain("Factura AAA 123");
    expect(mail.text).toContain("Termen de plată: 20.12.2026.");
    expect(mail.text.endsWith("SRL „Test Lift”\noffice@example.test")).toBe(true);
    expect(mail.replyTo).toBe("office@example.test");
  });

  it("names the months of a quarter (ADR-113)", () => {
    const quarter = { kind: "month", month: "2027-03", fromMonth: "2027-01" };
    const mail = (locale: "ro" | "ru") =>
      renderDocumentEmail("billing.documents", locale, { ...data, period: quarter });
    expect(mail("ro").subject).toBe("Acte de lucrări, Ianuarie – martie 2027 — SRL „Test Lift”");
    expect(mail("ru").subject).toContain("Январь – март 2027");
  });

  it("names a milestone in Russian and leaves out a missing invoice", () => {
    const mail = renderDocumentEmail("billing.documents", "ru", {
      ...data,
      company: { ...data.company, email: null },
      period: { kind: "milestone", label: "Аванс" },
      statements: [data.statements[0]],
      invoice: null,
    });
    expect(mail.subject).toContain("этап оплаты «Аванс»");
    expect(mail.text).toContain("акт выполненных работ за этап оплаты «Аванс»");
    expect(mail.text).not.toContain("e-Factura");
    expect(mail.replyTo).toBeUndefined();
  });

  it("refuses data the template doesn't allow", () => {
    expect(() =>
      renderDocumentEmail("billing.documents", "ro", { ...data, note: "<script>" }),
    ).toThrow();
  });
});
