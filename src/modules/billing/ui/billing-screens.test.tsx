import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { StatementReviewRow } from "../service/statements";
import type { InvoiceView, MonthInvoices } from "../service/invoices";
import { EFacturaSettingsScreen } from "./efactura-settings-screen";
import { InvoicesCard } from "./invoices-card";
import { matchesReview, type MonthChecklist, MonthScreen } from "./month-screen";
import { formatRate, VatRulesScreen } from "./vat-rules-screen";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/billing/periods/2026-11",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const row = (over: Partial<StatementReviewRow>): StatementReviewRow => ({
  id: "0193f1c2-0000-7000-8000-000000000001",
  contractId: "c1",
  clientId: "k1",
  number: null,
  versionId: "v1",
  versionNo: 1,
  status: "draft",
  netBani: 100000n,
  vatBani: 0n,
  totalBani: 100000n,
  warnings: [],
  needsRegeneration: false,
  inputsStale: false,
  elevators: 2,
  idleDays: 0,
  parts: 0,
  previousTotalBani: 100000n,
  ...over,
});

const checklist = (over: Partial<MonthChecklist> = {}): MonthChecklist => ({
  month: "2026-11",
  status: "review",
  generatedAt: null,
  servicing: { reportedIdle: 0, openEndedIdle: 0, requestedParts: 0 },
  uncoveredElevators: [],
  statements: {
    statements: 2,
    drafts: 2,
    live: 0,
    needsRegeneration: 0,
    inputsStale: 0,
    noVatRule: 0,
    zeroFee: 0,
    draftTotalBani: 300000n,
  },
  ready: true,
  ...over,
});

const rows = [
  row({ contractId: "c1" }),
  row({
    id: "0193f1c2-0000-7000-8000-000000000002",
    contractId: "c2",
    totalBani: 200000n,
    previousTotalBani: 150000n,
    needsRegeneration: true,
    warnings: [{ code: "NO_VAT_RULE", ref: "E-2" }],
  }),
];
const contracts = {
  c1: { number: "SRV-001", clientName: "Alpha SRL" },
  c2: { number: "SRV-002", clientName: "Beta SA" },
};

function renderMonth(canGenerate: boolean, over: Partial<MonthChecklist> = {}) {
  renderWithIntl(
    <ToastProvider>
      <MonthScreen
        checklist={checklist(over)}
        rows={rows}
        contracts={contracts}
        canGenerate={canGenerate}
        canSeeServicing
        generate={vi.fn()}
      />
    </ToastProvider>,
  );
}

beforeEach(() => {
  search.current = new URLSearchParams();
});

describe("matchesReview", () => {
  it("filters warnings, missing VAT rules, flags and changes", () => {
    const [plain, odd] = rows as [StatementReviewRow, StatementReviewRow];
    expect(matchesReview(plain, undefined)).toBe(true);
    expect(matchesReview(plain, "warnings")).toBe(false);
    expect(matchesReview(odd, "warnings")).toBe(true);
    expect(matchesReview(odd, "no_vat_rule")).toBe(true);
    expect(matchesReview(odd, "flagged")).toBe(true);
    expect(matchesReview(plain, "changed")).toBe(false);
    expect(matchesReview(odd, "changed")).toBe(true);
    expect(matchesReview(row({ previousTotalBani: null }), "changed")).toBe(true);
  });
});

describe("MonthScreen", () => {
  it("lists the statements with client, contract and change vs last month", () => {
    renderMonth(true);
    expect(screen.getAllByText("Alpha SRL").length).toBeGreaterThan(0);
    expect(screen.getAllByText("SRV-002").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Generate Again").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No VAT Rule").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Generate again" })).toBeInTheDocument();
  });

  it("applies the show filter from the URL", () => {
    search.current = new URLSearchParams("f.show=flagged");
    renderMonth(true);
    expect(screen.queryAllByText("Alpha SRL")).toHaveLength(0);
    expect(screen.getAllByText("Beta SA").length).toBeGreaterThan(0);
  });

  it("hides generation without the permission", () => {
    renderMonth(false);
    expect(screen.queryByRole("button", { name: /Generate/ })).toBeNull();
  });

  it("hides generation in a closed month", () => {
    renderMonth(true, { status: "closed" });
    expect(screen.queryByRole("button", { name: /Generate/ })).toBeNull();
  });

  it("names what blocks approval", () => {
    renderMonth(true, {
      ready: false,
      servicing: { reportedIdle: 3, openEndedIdle: 0, requestedParts: 0 },
    });
    expect(screen.getByRole("link", { name: "3 stops waiting for confirmation" })).toHaveAttribute(
      "href",
      "/servicing/idle-periods",
    );
    expect(screen.getAllByText("Blocks")).toHaveLength(1);
  });
});

describe("VatRulesScreen", () => {
  const rule = {
    id: "r1",
    buildingType: "commercial",
    lineKind: "service_fee",
    treatment: "standard",
    rateBp: 2000,
    efacturaVatCode: null,
    legalBasis: "Codul fiscal art. 96",
    from: "2026-01-01",
    until: null,
  };

  it("shows the rules and the new button only with the permission", () => {
    renderWithIntl(
      <ToastProvider>
        <VatRulesScreen rules={[rule]} canWrite={false} today="2026-12-12" create={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Commercial").length).toBeGreaterThan(0);
    expect(screen.getAllByText("20 %").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "New VAT rule" })).toBeNull();
  });

  it("formats basis points as a percentage", () => {
    expect(formatRate(2000)).toBe("20 %");
    expect(formatRate(0)).toBe("0 %");
    expect(formatRate(850)).toBe("8,5 %");
  });
});

describe("InvoicesCard", () => {
  const invoice = (over: Partial<InvoiceView>): InvoiceView => ({
    id: "0193f1c2-0000-7000-8000-0000000000a1",
    clientId: "k1",
    clientName: "Alpha SRL",
    buyerIdno: "1003600000002",
    versionNo: 1,
    status: "approved",
    netBani: 100000n,
    vatBani: 20000n,
    totalBani: 120000n,
    lines: 1,
    submission: null,
    problems: [],
    ...over,
  });
  const data = (invoices: InvoiceView[], over: Partial<MonthInvoices["sending"]> = {}) => ({
    month: "2026-11",
    invoices,
    sending: { mode: "soap" as const, configured: true, ...over },
  });

  function renderCard(d: MonthInvoices, withActions = true) {
    renderWithIntl(
      <ToastProvider>
        <InvoicesCard
          month="2026-11"
          data={d}
          closed={false}
          issue={withActions ? vi.fn() : undefined}
          send={withActions ? vi.fn() : undefined}
          markExported={withActions ? vi.fn() : undefined}
          exportHref={withActions ? "/api/v1/billing/periods/2026-11/efactura.xml" : undefined}
          settingsHref="/billing/settings/efactura"
        />
      </ToastProvider>,
    );
  }

  it("offers issuing, sending, the XML and marking exported by permission", () => {
    renderCard(
      data([
        invoice({ id: "0193f1c2-0000-7000-8000-0000000000a2", status: "draft" }),
        invoice({}),
        invoice({
          id: "0193f1c2-0000-7000-8000-0000000000a3",
          clientName: "Beta SA",
          problems: ["buyer_idno"],
        }),
        invoice({
          id: "0193f1c2-0000-7000-8000-0000000000a4",
          clientName: "Gamma SRL",
          status: "uploaded",
          submission: {
            state: "draft_created",
            seria: "EBN",
            number: "0000123",
            lastError: null,
            gateway: "soap",
            postedUnconfirmed: false,
          },
        }),
      ]),
    );
    expect(screen.getByRole("button", { name: "Issue 1 invoice" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send to e-Factura (1)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Download XML" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark exported" })).toBeTruthy();
    expect(screen.getAllByText("Client IDNO missing").length).toBeGreaterThan(0);
    expect(screen.getAllByText("EBN 0000123").length).toBeGreaterThan(0);
    expect(screen.getByText("1 invoice can't be sent")).toBeTruthy();
  });

  it("says when sending is simulated or not connected, and hides actions without permission", () => {
    renderCard(data([invoice({})], { mode: "fake" }), false);
    expect(screen.getByText(/Test mode: invoices go to a simulated e-Factura/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send to e-Factura/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Download XML" })).toBeNull();
  });

  it("points to the settings when the account is not connected", () => {
    renderCard(data([invoice({})], { configured: false }));
    expect(screen.getByText(/account is not connected/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send to e-Factura/ })).toBeNull();
  });
});

describe("EFacturaSettingsScreen", () => {
  it("shows the API user but never a password", () => {
    renderWithIntl(
      <ToastProvider>
        <EFacturaSettingsScreen
          settings={{
            mode: "soap",
            configured: true,
            username: "api-user",
            endpoint: "https://api-test.fisc.md/Service.svc",
            updatedAt: new Date("2026-12-12T10:00:00Z"),
          }}
          save={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("api-user")).toBeTruthy();
    expect(screen.getByText("Saved (hidden)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });
});
