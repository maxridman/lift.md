import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import type { FieldValues } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { RegisterCompanyDetail } from "../ports";
import type { ClientRegisterChange, CompanyOption } from "../service/company";
import { CompanyPicker } from "./company-picker";
import { RegisterChangesScreen } from "./register-changes-screen";
import { formatShare, StateRegisterPanel } from "./state-register-panel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/register/clients",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const CLIENT_ID = "0194f1c2-0000-7000-8000-000000000001";

const option = (over: Partial<CompanyOption> = {}): CompanyOption => ({
  idno: "1003600044662",
  name: 'Societatea cu Răspundere Limitată "AUGUSTELIFT"',
  legalForm: "Societate cu răspundere limitată",
  legalFormShort: "SRL",
  address: "mun. Chişinău, str. Test 1",
  status: "active",
  registeredOn: "2010-03-15",
  liquidatedOn: null,
  existingClient: null,
  ...over,
});

const detail = (over: Partial<RegisterCompanyDetail> = {}): RegisterCompanyDetail => ({
  idno: "1003600044662",
  name: 'Societatea cu Răspundere Limitată "AUGUSTELIFT"',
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
  ],
  activities: [{ code: "4329", licensed: false, name: "Alte lucrări de instalaţii" }],
  ...over,
});

/** The picker inside a stand-in form that records what it fills in. */
function PickerHarness({
  hits,
  details = { administrator: "ZAVTUR ALEXEI", snapshotDate: "2026-12-07", otherLeaders: [] },
}: {
  hits: CompanyOption[];
  details?: {
    administrator: string | null;
    snapshotDate: string | null;
    otherLeaders: { personName: string; roleText: string | null }[];
  };
}) {
  const [values, setValues] = useState<FieldValues>({ idno: "" });
  return (
    <>
      <CompanyPicker
        filler={{ values, setValues: (next) => setValues((v) => ({ ...v, ...next })) }}
        search={async () => ({ ok: true, data: hits })}
        details={async () => ({ ok: true, data: details })}
      />
      <output data-testid="values">{JSON.stringify(values)}</output>
    </>
  );
}

async function pickFirst(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("combobox", { name: "Find in the State Register" }), "aug");
  await user.click(await screen.findByRole("option", { name: /AUGUSTELIFT/ }));
}

describe("CompanyPicker", () => {
  it("fills name, IDNO, short legal form, address and the administrator", async () => {
    const user = userEvent.setup();
    renderWithIntl(<PickerHarness hits={[option()]} />);
    await pickFirst(user);
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId("values").textContent ?? "{}")).toEqual({
        legalName: 'Societatea cu Răspundere Limitată "AUGUSTELIFT"',
        idno: "1003600044662",
        legalForm: "SRL",
        legalAddress: "mun. Chişinău, str. Test 1",
        administrator: "ZAVTUR ALEXEI",
      }),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns about a company in liquidation, with the register's date and raw role", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <PickerHarness
        hits={[option({ status: "in_liquidation" })]}
        details={{
          administrator: null,
          snapshotDate: "2026-12-07",
          otherLeaders: [{ personName: "POPA ANA", roleText: "Lichidator" }],
        }}
      />,
    );
    await pickFirst(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("In liquidation");
    expect(alert).toHaveTextContent("Per the state register, 07.12.2026.");
    expect(alert).toHaveTextContent("POPA ANA [Lichidator]");
  });

  it("warns, with a link, when a client already has the IDNO", async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <PickerHarness
        hits={[option({ existingClient: { id: CLIENT_ID, legalName: "AUGUSTELIFT SRL" } })]}
      />,
    );
    await pickFirst(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A client with this IDNO already exists");
    expect(within(alert).getByRole("link", { name: "Open AUGUSTELIFT SRL" })).toHaveAttribute(
      "href",
      `/register/clients/${CLIENT_ID}`,
    );
  });
});

describe("StateRegisterPanel", () => {
  const client = { id: CLIENT_ID, updatedAt: "2026-12-13T08:00:00.000Z" };

  it("says not in register without an IDNO or a match", () => {
    const { rerender } = renderWithIntl(
      <ToastProvider>
        <StateRegisterPanel client={client} info={{ state: "no_idno" }} />
      </ToastProvider>,
    );
    expect(screen.getByText("Not in the state register")).toBeInTheDocument();
    rerender(
      <ToastProvider>
        <StateRegisterPanel client={client} info={{ state: "not_found", idno: "1003600044662" }} />
      </ToastProvider>,
    );
    expect(screen.getByText(/No company with IDNO 1003600044662/)).toBeInTheDocument();
  });

  it("shows the register's view, notes differences, and applies the chosen ones", async () => {
    const user = userEvent.setup();
    const update = vi.fn(async () => ({ ok: true as const, data: null }));
    renderWithIntl(
      <ToastProvider>
        <StateRegisterPanel
          client={client}
          info={{
            state: "found",
            company: detail({ status: "insolvent" }),
            differences: [
              { field: "legalName", client: "AUGUSTELIFT SRL", register: "SRL AUGUSTELIFT" },
              { field: "legalAddress", client: "str. Veche 2", register: "str. Test 1" },
            ],
          }}
          update={update}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Per the state register, 07.12.2026")).toBeInTheDocument();
    expect(screen.getByText("Insolvent")).toBeInTheDocument();
    expect(screen.getByText("ZAVTUR ALEXEI")).toBeInTheDocument();
    expect(screen.getByText(/50,00 %/)).toBeInTheDocument();
    expect(screen.getByText("Alte lucrări de instalaţii")).toBeInTheDocument();
    expect(screen.getByText("Differs from the register")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Update From Register" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: /Legal address/ }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        clientId: CLIENT_ID,
        expectedUpdatedAt: client.updatedAt,
        registerSnapshotDate: "2026-12-07",
        fields: ["legalName"],
      }),
    );
  });

  it("offers no update without the write permission", () => {
    renderWithIntl(
      <ToastProvider>
        <StateRegisterPanel
          client={client}
          info={{
            state: "found",
            company: detail(),
            differences: [{ field: "legalName", client: "X", register: "Y" }],
          }}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Update From Register" })).toBeNull();
  });

  it("formats founder shares from basis points", () => {
    expect(formatShare(5000)).toBe("50,00 %");
    expect(formatShare(3333)).toBe("33,33 %");
    expect(formatShare(5)).toBe("0,05 %");
  });
});

describe("RegisterChangesScreen", () => {
  const change = (over: Partial<ClientRegisterChange> = {}): ClientRegisterChange => ({
    clientId: CLIENT_ID,
    clientName: "AUGUSTELIFT SRL",
    idno: "1003600044662",
    companyName: "AUGUSTELIFT",
    status: "liquidated",
    kind: "status",
    oldValue: "active",
    newValue: "liquidated",
    snapshotDate: "2026-12-07",
    ...over,
  });

  it("lists changes with the client link and the register's values", () => {
    renderWithIntl(
      <RegisterChangesScreen
        rows={[
          change(),
          change({ kind: "leaders", oldValue: "A [Administrator]", newValue: "B [Lichidator]" }),
        ]}
      />,
    );
    expect(screen.getAllByRole("link", { name: "AUGUSTELIFT SRL" })[0]).toHaveAttribute(
      "href",
      `/register/clients/${CLIENT_ID}`,
    );
    expect(screen.getAllByText("Liquidated").length).toBeGreaterThan(0);
    expect(screen.getAllByText("B [Lichidator]").length).toBeGreaterThan(0);
  });

  it("explains an empty list", () => {
    renderWithIntl(<RegisterChangesScreen rows={[]} />);
    expect(screen.getByText("No changes for our clients")).toBeInTheDocument();
  });
});
