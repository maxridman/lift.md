import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { RegisterCompanyDetail } from "../ports";
import type { CompanyOption, RegisterCompanyView } from "../service/company";
import { companyPrefill } from "./client-fields";
import { CompanyDetailScreen } from "./company-detail-screen";
import { CompanySearchScreen } from "./company-search-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/companies",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);
vi.mock("../actions", () => ({ createClientAction: vi.fn() }));

const IDNO = "1003600044662";
const CLIENT_ID = "0194f1c2-0000-7000-8000-000000000001";
const NAME = 'Societatea cu Răspundere Limitată "AUGUSTELIFT"';

const hit = (over: Partial<CompanyOption> = {}): CompanyOption => ({
  idno: IDNO,
  name: NAME,
  legalForm: "Societate cu răspundere limitată",
  legalFormShort: "SRL",
  address: "mun. Chişinău, str. Test 1",
  status: "active",
  registeredOn: "2010-03-15",
  liquidatedOn: null,
  existingClient: null,
  ...over,
});

const company = (over: Partial<RegisterCompanyDetail> = {}): RegisterCompanyDetail => ({
  idno: IDNO,
  name: NAME,
  legalForm: "Societate cu răspundere limitată",
  address: "mun. Chişinău, str. Test 1",
  status: "active",
  registeredOn: "2010-03-15",
  liquidatedOn: null,
  snapshotDate: "2026-12-07",
  roles: [
    {
      kind: "administrator",
      personName: "ZAVTUR ALEXEI",
      roleText: "Administrator",
      shareBp: null,
    },
    { kind: "founder", personName: "CARA VIORICA", roleText: null, shareBp: 5000 },
    { kind: "founder", personName: "ZAVTUR ALEXEI", roleText: null, shareBp: 5000 },
  ],
  activities: [{ code: "4329", licensed: false, name: "Alte lucrări de instalaţii" }],
  ...over,
});

const view = (over: Partial<RegisterCompanyView> = {}): RegisterCompanyView => ({
  company: company(),
  legalFormShort: "SRL",
  administrator: "ZAVTUR ALEXEI",
  existingClient: null,
  ...over,
});

function renderDetail(v: RegisterCompanyView, canAdd: boolean) {
  return renderWithIntl(
    <ToastProvider>
      <CompanyDetailScreen view={v} canAdd={canAdd} />
    </ToastProvider>,
  );
}

describe("CompanySearchScreen", () => {
  it("asks for a query before searching", () => {
    renderWithIntl(<CompanySearchScreen q="" hits={[]} />);
    expect(screen.getByText("Search the state register")).toBeInTheDocument();
  });

  it("says to wait instead of results when searches are rate limited", () => {
    renderWithIntl(<CompanySearchScreen q="aug" hits={[]} limited />);
    expect(screen.getByText("Too many searches")).toBeInTheDocument();
    expect(screen.getByText("Try again in a minute.")).toBeInTheDocument();
    expect(screen.queryByText("No companies found")).not.toBeInTheDocument();
  });

  it("says when nothing matched", () => {
    renderWithIntl(<CompanySearchScreen q="zzz" hits={[]} />);
    expect(screen.getByText("No companies found")).toBeInTheDocument();
  });

  it("lists hits with status, a link to the details and our client", () => {
    renderWithIntl(
      <CompanySearchScreen
        q="aug"
        hits={[
          hit(),
          hit({
            idno: "1003600000017",
            name: "ÎI OTHER",
            status: "liquidated",
            existingClient: { id: CLIENT_ID, legalName: "OTHER ÎI" },
          }),
        ]}
      />,
    );
    const table = screen.getAllByRole("table")[0]!;
    expect(within(table).getByRole("link", { name: NAME })).toHaveAttribute(
      "href",
      `/register/companies/${IDNO}`,
    );
    expect(within(table).getByText(IDNO)).toBeInTheDocument();
    expect(within(table).getByText("Liquidated")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: /Already a Client/ })).toHaveAttribute(
      "href",
      `/register/clients/${CLIENT_ID}`,
    );
  });
});

describe("CompanyDetailScreen", () => {
  it("shows everything the register has, founders with their shares", () => {
    renderDetail(view(), false);
    expect(screen.getByRole("heading", { level: 1, name: NAME })).toBeInTheDocument();
    expect(screen.getByText("Per the state register, 07.12.2026")).toBeInTheDocument();
    expect(screen.getByText("CARA VIORICA")).toBeInTheDocument();
    expect(screen.getAllByText(/50,00 %/)).toHaveLength(2);
    expect(screen.getByText("Societate cu răspundere limitată")).toBeInTheDocument();
    expect(screen.getByText("Alte lucrări de instalaţii")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

  it("warns about a company in liquidation with the register's raw role", () => {
    renderDetail(
      view({
        company: company({
          status: "in_liquidation",
          roles: [
            { kind: "liquidator", personName: "POPA ANA", roleText: "Lichidator", shareBp: null },
          ],
        }),
      }),
      true,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("In liquidation");
    expect(screen.getByText("Register role: Lichidator")).toBeInTheDocument();
  });

  it("offers Add as Client only with the write permission", () => {
    renderDetail(view(), false);
    expect(screen.queryByRole("button", { name: "Add as Client" })).toBeNull();
  });

  it("opens the New Client form prefilled like the register picker", async () => {
    const user = userEvent.setup();
    renderDetail(view(), true);
    await user.click(screen.getByRole("button", { name: "Add as Client" }));
    const dialog = await screen.findByRole("dialog", { name: "New client" });
    expect(within(dialog).getByLabelText(/^Legal name/)).toHaveValue(NAME);
    expect(within(dialog).getByLabelText(/^IDNO/)).toHaveValue(IDNO);
    expect(within(dialog).getByLabelText(/^Legal form/)).toHaveValue("SRL");
    expect(within(dialog).getByLabelText(/^Legal address/)).toHaveValue(
      "mun. Chişinău, str. Test 1",
    );
    expect(within(dialog).getByLabelText(/^Administrator/)).toHaveValue("ZAVTUR ALEXEI");
  });

  it("links to the client instead when one already has the IDNO", () => {
    renderDetail(view({ existingClient: { id: CLIENT_ID, legalName: "AUGUSTELIFT SRL" } }), true);
    expect(screen.getByText("Already a Client")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open AUGUSTELIFT SRL" })).toHaveAttribute(
      "href",
      `/register/clients/${CLIENT_ID}`,
    );
    expect(screen.queryByRole("button", { name: "Add as Client" })).toBeNull();
  });
});

describe("companyPrefill", () => {
  it("fills the New Client fields from a register company", () => {
    expect(companyPrefill(hit(), "ZAVTUR ALEXEI")).toEqual({
      legalName: NAME,
      idno: IDNO,
      legalForm: "SRL",
      legalAddress: "mun. Chişinău, str. Test 1",
      administrator: "ZAVTUR ALEXEI",
    });
    expect(companyPrefill(hit({ idno: null, legalFormShort: null, address: null }), null)).toEqual({
      legalName: NAME,
      idno: "",
      legalForm: "",
      legalAddress: "",
      administrator: "",
    });
  });
});
