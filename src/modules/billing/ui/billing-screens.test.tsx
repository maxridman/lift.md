import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { StatementReviewRow } from "../service/statements";
import type { InvoiceView, MonthInvoices } from "../service/invoices";
import { EFacturaSettingsScreen } from "./efactura-settings-screen";
import { InvoicesCard } from "./invoices-card";
import { matchesReview, type MonthChecklist, MonthScreen } from "./month-screen";
import type { PaymentView, ReceivableView } from "../service/payments";
import { PaymentScreen, PaymentsScreen, ReceivablesScreen } from "./payments-screens";
import { PeriodsScreen } from "./periods-screen";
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
  address: "str. Test 5, Chișinău",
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
  idleDeductionBani: 0n,
  parts: 0,
  previousTotalBani: 100000n,
  quarterly: false,
  ...over,
});

const checklist = (over: Partial<MonthChecklist> = {}): MonthChecklist => ({
  month: "2026-11",
  status: "review",
  generatedAt: null,
  servicing: { reportedIdle: 0, openEndedIdle: 0, requestedParts: 0, unpricedParts: 0 },
  uncoveredElevators: [],
  quarterlyLater: [],
  statements: {
    statements: 2,
    drafts: 2,
    live: 0,
    needsRegeneration: 0,
    inputsStale: 0,
    noVatRule: 0,
    zeroFee: 0,
    draftTotalBani: 300000n,
    monthTotalBani: 300000n,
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

function renderMonth(
  canGenerate: boolean,
  over: Partial<MonthChecklist> = {},
  comparisonHref?: string,
) {
  renderWithIntl(
    <ToastProvider>
      <MonthScreen
        checklist={checklist(over)}
        rows={rows}
        contracts={contracts}
        canGenerate={canGenerate}
        canSeeServicing
        generate={vi.fn()}
        comparisonHref={comparisonHref}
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

  it("offers the lines download for the parallel run only with billing.export, closed or not", () => {
    renderMonth(false);
    expect(screen.queryByRole("link", { name: /Download lines/ })).toBeNull();
    cleanup();
    renderMonth(false, { status: "closed" }, "/api/v1/billing/periods/2026-11/statements.xlsx");
    expect(screen.getByRole("link", { name: "Download lines (XLSX)" })).toHaveAttribute(
      "href",
      "/api/v1/billing/periods/2026-11/statements.xlsx",
    );
  });

  it("shows stopped days and what they took off in blue bold (CRM revision 1)", () => {
    renderWithIntl(
      <ToastProvider>
        <MonthScreen
          checklist={checklist()}
          rows={[row({ idleDays: 6, idleDeductionBani: 30000n })]}
          contracts={contracts}
          canGenerate
          generate={vi.fn()}
        />
      </ToastProvider>,
    );
    const deduction = screen.getAllByTitle("Taken off for stopped days, before VAT")[0]!;
    expect(deduction).toHaveTextContent("300,00");
    expect(deduction.closest("span.text-primary")).toHaveClass("font-semibold");
  });

  it("generates again only the ticked clients' contracts", async () => {
    const generate = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        month: "2026-11-01",
        created: 0,
        regenerated: 0,
        unchanged: 1,
        cancelled: 0,
        stale: 0,
        failed: [],
      },
    });
    renderWithIntl(
      <ToastProvider>
        <MonthScreen
          checklist={checklist()}
          rows={rows}
          contracts={contracts}
          canGenerate
          generate={generate}
        />
      </ToastProvider>,
    );
    const user = userEvent.setup();
    // Rows in order Alpha (c1), Beta (c2); tick Beta only.
    await user.click(screen.getAllByRole("checkbox", { name: "Select row" })[1]!);
    await user.click(screen.getByRole("button", { name: "Generate for selected" }));
    expect(generate).toHaveBeenCalledWith({
      month: "2026-11",
      statementIds: ["0193f1c2-0000-7000-8000-000000000002"],
    });
    // Max, 2026-12-14 ("nothing happens when generating"): the screen says what the run did,
    // links the ticked client's statement and names the next step.
    expect((await screen.findAllByText("1 draft already up to date")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Nothing in servicing changed/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open statement" })).toHaveAttribute(
      "href",
      expect.stringContaining(rows[1]!.id),
    );
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("link", { name: "Open statement" })).toBeNull();
  });

  it("deletes the ticked drafts with a reason, and only with the permission (ADR-104)", async () => {
    const discard = vi.fn().mockResolvedValue({ ok: true, data: {} });
    const approved = row({
      id: "0193f1c2-0000-7000-8000-000000000003",
      contractId: "c2",
      status: "approved",
    });
    const screenWith = (action?: typeof discard) => (
      <ToastProvider>
        <MonthScreen
          checklist={checklist()}
          rows={[rows[0]!, approved]}
          contracts={contracts}
          canGenerate
          generate={vi.fn()}
          discard={action}
        />
      </ToastProvider>
    );
    const { unmount } = renderWithIntl(screenWith());
    expect(screen.queryByRole("button", { name: "Delete drafts" })).toBeNull();
    unmount();

    renderWithIntl(screenWith(discard));
    const user = userEvent.setup();
    for (const box of screen.getAllByRole("checkbox", { name: "Select row" })) {
      await user.click(box);
    }
    await user.click(screen.getByRole("button", { name: "Delete selected drafts" }));
    // The approved statement is left out of the count and of the request.
    const dialog = await screen.findByRole("dialog", { name: "Delete 1 draft of November 2026?" });
    await user.type(within(dialog).getByRole("textbox"), "generated too early");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(discard).toHaveBeenCalledWith({
      month: "2026-11",
      statementIds: [rows[0]!.id],
      reason: "generated too early",
    });
  });

  it("names what blocks approval", () => {
    renderMonth(true, {
      ready: false,
      servicing: { reportedIdle: 3, openEndedIdle: 0, requestedParts: 0, unpricedParts: 2 },
    });
    expect(screen.getByRole("link", { name: "3 stops waiting for confirmation" })).toHaveAttribute(
      "href",
      "/servicing/idle-periods",
    );
    // A part approved without a price blocks too (CRM revision 1, remark 2).
    expect(screen.getByRole("link", { name: "2 approved parts need a price" })).toHaveAttribute(
      "href",
      "/servicing/parts#awaiting-price",
    );
    expect(screen.getAllByText("Blocks")).toHaveLength(2);
  });

  it("marks quarterly statements and says when the waiting contracts are billed (ADR-113)", () => {
    renderWithIntl(
      <ToastProvider>
        <MonthScreen
          checklist={checklist({ quarterlyLater: [{ contractId: "c9", number: "SRV-009" }] })}
          rows={[row({ quarterly: true })]}
          contracts={contracts}
          canGenerate
          generate={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Quarterly").length).toBeGreaterThan(0);
    expect(
      screen.getByText("1 contract gets a quarterly statement with December 2026"),
    ).toBeInTheDocument();
    expect(screen.getByText("SRV-009")).toBeInTheDocument();
  });

  it("names the contracts without a statement that keep a month open", () => {
    const base = checklist();
    renderWithIntl(
      <ToastProvider>
        <MonthScreen
          checklist={{ ...base, statements: { ...base.statements, drafts: 0, live: 2 } }}
          rows={rows}
          contracts={contracts}
          canGenerate
          generate={vi.fn()}
          close={vi.fn()}
          closeBlockers={{
            drafts: 0,
            flagged: 0,
            notSent: 0,
            draftInvoices: 0,
            invoicesNotSent: 0,
            notBilled: [{ contractId: "c9", number: "SRV-009", address: "str. Test 9" }],
            openEdits: 0,
            undecided: [{ contractId: "c8", number: "SRV-008" }],
          }}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/No statement yet for contracts: SRV-009/)).toBeInTheDocument();
    expect(screen.getByText(/stop or part to decide.*SRV-008/i)).toBeInTheDocument();
    expect(screen.queryByText(/nothing else/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close month" })).toBeDisabled();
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

const payment = (over: Partial<PaymentView> = {}): PaymentView => ({
  id: "0193f1c2-0000-7000-8000-0000000000p1",
  clientId: "k1",
  receivedOn: "2026-11-20",
  amountBani: 150000n,
  method: "bank_transfer",
  reference: "OP 123",
  voidedAt: null,
  voidReason: null,
  bankTransactionId: null,
  receivableTypeId: null,
  allocatedBani: 100000n,
  createdAt: new Date("2026-11-20T10:00:00Z"),
  creditBani: 50000n,
  ...over,
});

describe("PaymentsScreen", () => {
  it("lists payments with client names and offers recording only to writers", () => {
    const { unmount } = renderWithIntl(
      <ToastProvider>
        <PaymentsScreen
          payments={[payment(), payment({ id: "p2", voidedAt: new Date(), creditBani: 0n })]}
          clients={[{ id: "k1", name: "Ascensor SRL", idno: null }]}
          pickable={[{ id: "k1", name: "Ascensor SRL", idno: null }]}
          canWrite
          record={vi.fn()}
          today="2026-12-02"
        />
      </ToastProvider>,
    );
    // Table and cards both render each row.
    expect(screen.getAllByText("Ascensor SRL")).toHaveLength(4);
    expect(screen.getAllByText("Voided").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Record payment" })).toBeTruthy();
    unmount();
    renderWithIntl(
      <ToastProvider>
        <PaymentsScreen
          payments={[]}
          clients={[]}
          pickable={[]}
          canWrite={false}
          record={vi.fn()}
          today="2026-12-02"
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Record payment" })).toBeNull();
    expect(screen.getByText("No payments yet")).toBeTruthy();
  });
});

describe("PaymentScreen", () => {
  const view = (over: Partial<PaymentView> = {}) => ({
    payment: payment(over),
    allocations: [
      {
        id: "a1",
        statementId: "s1",
        receivableId: null,
        description: null,
        number: "SW-2026-00001",
        periodMonth: "2026-10-01",
        quarterly: false,
        amountBani: 100000n,
        createdAt: new Date(),
        reversedAt: null,
      },
    ],
    openReceivables: [],
    open: [
      {
        id: "s2",
        number: "SW-2026-00002",
        periodMonth: "2026-11-01",
        dueDate: "2026-12-15",
        totalBani: 100000n,
        paidBani: 0n,
      },
    ],
  });

  it("offers applying the rest, reversing and voiding while the payment is live", () => {
    renderWithIntl(
      <ToastProvider>
        <PaymentScreen
          view={view()}
          clientName="Ascensor SRL"
          canWrite
          allocate={vi.fn()}
          reverse={vi.fn()}
          voidIt={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("SW-2026-00001").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Apply to oldest" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Reverse" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Void payment" })).toBeTruthy();
  });

  it("shows a voided payment read-only, with its reason", () => {
    renderWithIntl(
      <ToastProvider>
        <PaymentScreen
          view={view({ voidedAt: new Date(), voidReason: "recorded twice", creditBani: 0n })}
          clientName="Ascensor SRL"
          canWrite
          allocate={vi.fn()}
          reverse={vi.fn()}
          voidIt={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("recorded twice")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Void payment" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });
});

describe("ReceivablesScreen", () => {
  const rec = (over: Partial<ReceivableView>): ReceivableView => ({
    clientId: "k1",
    clientName: "Ascensor SRL",
    statements: 2,
    outstandingBani: 200000n,
    overdueBani: 100000n,
    oldestOverdue: "2026-10-15",
    creditBani: 0n,
    status: "overdue",
    ...over,
  });

  it("totals what is owed and links accounts only for billing readers", () => {
    search.current = new URLSearchParams();
    renderWithIntl(
      <ToastProvider>
        <ReceivablesScreen
          rows={[
            rec({}),
            rec({
              clientId: "k2",
              clientName: "Lift Plus",
              overdueBani: 0n,
              status: "open",
              oldestOverdue: null,
            }),
          ]}
          today="2026-12-02"
          canOpenAccounts={false}
          exportHref={null}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Lift Plus").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Ascensor SRL" })).toBeNull();
    expect(screen.queryByText("Download XLSX")).toBeNull();
  });

  it("filters by status from the URL", () => {
    search.current = new URLSearchParams("f.status=open");
    renderWithIntl(
      <ToastProvider>
        <ReceivablesScreen
          rows={[rec({}), rec({ clientId: "k2", clientName: "Lift Plus", status: "open" })]}
          today="2026-12-02"
          canOpenAccounts
          exportHref="/api/v1/billing/receivables.xlsx?locale=en"
        />
      </ToastProvider>,
    );
    expect(screen.queryByText("Ascensor SRL")).toBeNull();
    expect(screen.getByText("Download XLSX")).toBeTruthy();
    search.current = new URLSearchParams();
  });
});

describe("PeriodsScreen", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });
  const month = (m: string, status: "not_generated" | "review") => ({
    month: m,
    status,
    generatedAt: null,
    closedAt: null,
    statements: 0,
    drafts: 0,
    live: 0,
    sent: 0,
    flagged: 0,
    totalBani: 0n,
  });

  it("lists a month never generated with a Generate button to open it", () => {
    renderWithIntl(
      <PeriodsScreen
        periods={[month("2026-12", "not_generated"), month("2026-11", "review")]}
        canGenerate
      />,
    );
    expect(screen.getAllByText("Not Generated").length).toBeGreaterThan(0);
    const generate = screen.getAllByRole("link", {
      name: /Generate the statements of December 2026/,
    });
    expect(generate[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/billing/periods/2026-12"),
    );
    expect(
      screen.queryAllByRole("link", { name: /Generate the statements of November 2026/ }),
    ).toHaveLength(0);
  });

  it("shows no Generate button to a reader who can't generate", () => {
    renderWithIntl(
      <PeriodsScreen periods={[month("2026-12", "not_generated")]} canGenerate={false} />,
    );
    expect(screen.queryByRole("link", { name: /Generate/ })).not.toBeInTheDocument();
  });
});
