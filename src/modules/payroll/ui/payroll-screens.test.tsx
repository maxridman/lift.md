import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import { createEmployeeSchema } from "../schemas";
import { PayrollEmployeesScreen } from "./employees-screen";
import { type PayrollMonthActions, PayrollMonthScreen } from "./month-screen";
import { PayrollMonthsScreen } from "./months-screen";
import { PayrollSettingsScreen } from "./settings-screen";
import {
  currentSalary,
  type EmployeeView,
  type PayrollEmployeeRow,
  type PayrollMonthScreenView,
} from "./view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/payroll/2026-12",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const ION = "0194f1c2-0000-7000-8000-0000000000a1";
const ANA = "0194f1c2-0000-7000-8000-0000000000a2";
const PROJECT = "0194f1c2-0000-7000-8000-0000000000b1";

const person = (over: Partial<PayrollEmployeeRow>): PayrollEmployeeRow => ({
  employeeId: ION,
  name: "Ion Installer",
  iban: "MD24AG000225100013104168",
  baseBani: 1_550_000n,
  bonusBani: 50_000n,
  leaveBani: 0n,
  additionsBani: 0n,
  deductionsBani: 0n,
  grossBani: 1_600_000n,
  withholdingsBani: 192_000n,
  netBani: 1_408_000n,
  warnings: [],
  ...over,
});

const monthView = (over: Partial<PayrollMonthScreenView>): PayrollMonthScreenView => ({
  month: "2026-12",
  status: "draft",
  version: 3,
  generatedAt: "2026-12-13T09:00:00Z",
  approvedAt: null,
  paidAt: null,
  stale: false,
  blocking: false,
  totals: { grossBani: 1_600_000n, withholdingsBani: 192_000n, netBani: 1_408_000n },
  employees: [person({})],
  lines: [
    {
      id: "l1",
      employeeId: ANA,
      employeeName: "Ana Mid-Month",
      kind: "base",
      subkind: null,
      amountBani: 1_550_000n,
      days: null,
      quantity: null,
      note: null,
      computed: true,
      voided: false,
      voidReason: null,
    },
    {
      id: "l2",
      employeeId: ION,
      employeeName: "Ion Installer",
      kind: "withholding",
      subkind: "income_tax",
      amountBani: 192_000n,
      days: null,
      quantity: null,
      note: "December",
      computed: false,
      voided: false,
      voidReason: null,
    },
  ],
  credits: [],
  ...over,
});

const actions = (): PayrollMonthActions => ({
  generate: vi.fn(async () => ({ ok: true as const, data: {} })),
  addLine: vi.fn(),
  voidLine: vi.fn(async () => ({ ok: true as const, data: undefined })),
  credit: vi.fn(async () => ({ ok: true as const, data: { id: "c1" } })),
  removeCredit: vi.fn(),
  approve: vi.fn(async () => ({ ok: true as const, data: undefined })),
  reopen: vi.fn(async () => ({ ok: true as const, data: undefined })),
  markPaid: vi.fn(),
});

function renderMonth(
  view: PayrollMonthScreenView,
  options: {
    canWrite?: boolean;
    canApprove?: boolean;
    acts?: PayrollMonthActions;
    suggestions?: Parameters<typeof PayrollMonthScreen>[0]["suggestions"];
  } = {},
) {
  const acts = options.acts ?? actions();
  renderWithIntl(
    <ToastProvider>
      <PayrollMonthScreen
        view={view}
        employees={[
          { id: ION, name: "Ion Installer" },
          { id: ANA, name: "Ana Mid-Month" },
        ]}
        suggestions={options.suggestions}
        canWrite={options.canWrite ?? true}
        canApprove={options.canApprove ?? true}
        exportHref="/api/v1/payroll/2026-12/export.xlsx?locale=en"
        actions={acts}
      />
    </ToastProvider>,
  );
  return acts;
}

describe("PayrollMonthScreen", () => {
  beforeEach(cleanup);

  it("shows a calculated draft with totals, lines and the workflow buttons", async () => {
    const acts = renderMonth(monthView({}));
    expect(
      screen.getByRole("heading", { level: 1, name: "Payroll for December 2026" }),
    ).toBeTruthy();
    expect(screen.getAllByText("Draft").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ion Installer").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Withholding: Income tax").length).toBeGreaterThan(0);
    // Only the manual line can be cancelled; the calculated one can't.
    expect(
      screen.getAllByRole("button", { name: "Cancel line for Ion Installer" }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Cancel line for Ana Mid-Month" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add Line" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recalculate" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Download XLSX/ })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    const approve = screen.getByRole("button", { name: "Approve" });
    expect((approve as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(approve);
    const dialog = screen.getByRole("dialog", { name: "Approve payroll for December 2026?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect(acts.approve).toHaveBeenCalledWith({ month: "2026-12-01", version: 3 });
  });

  it("asks to calculate a month that has not started", async () => {
    const acts = renderMonth(
      monthView({
        status: null,
        version: null,
        generatedAt: null,
        employees: [],
        lines: [],
        totals: { grossBani: 0n, withholdingsBani: 0n, netBani: 0n },
      }),
    );
    expect(screen.getAllByText("Not started").length).toBeGreaterThan(0);
    expect(screen.getByText("Not calculated yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Calculate" }));
    expect(acts.generate).toHaveBeenCalledWith({ month: "2026-12-01" });
  });

  it("warns when the inputs changed and keeps approval disabled", () => {
    renderMonth(monthView({ stale: true }));
    expect(screen.getByText("Inputs changed since the last calculation")).toBeTruthy();
    const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
  });

  it("blocks approval on a negative net and flags the employee", () => {
    renderMonth(
      monthView({
        blocking: true,
        employees: [person({ netBani: -10_000n, warnings: ["NEGATIVE_NET"] })],
      }),
    );
    expect(screen.getByText("Someone's net pay is below zero")).toBeTruthy();
    expect(screen.getAllByText("Net below zero").length).toBeGreaterThan(0);
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("blocks approval when someone paid has no IBAN", () => {
    renderMonth(monthView({ employees: [person({ iban: null, warnings: ["NO_IBAN"] })] }));
    expect(screen.getByText("Someone paid this month has no IBAN")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("freezes an approved month: export, reopen with a reason and mark paid only", async () => {
    const acts = renderMonth(
      monthView({ status: "approved", version: 4, approvedAt: "2026-12-14T08:00:00Z" }),
    );
    expect(screen.getAllByText("Approved").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Download XLSX/ }).getAttribute("href")).toBe(
      "/api/v1/payroll/2026-12/export.xlsx?locale=en",
    );
    expect(screen.queryByRole("button", { name: "Add Line" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Recalculate" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel line/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Mark Paid" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Reopen" }));
    const dialog = screen.getByRole("dialog", { name: "Reopen payroll for December 2026?" });
    await userEvent.type(within(dialog).getByRole("textbox"), "Wrong leave days");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reopen" }));
    expect(acts.reopen).toHaveBeenCalledWith({
      month: "2026-12-01",
      version: 4,
      reason: "Wrong leave days",
    });
  });

  it("shows a paid month without workflow buttons", () => {
    renderMonth(monthView({ status: "paid", paidAt: "2026-12-20T08:00:00Z" }));
    expect(screen.getByRole("link", { name: /Download XLSX/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark Paid" })).toBeNull();
  });

  it("hides changes without payroll.write and steps without payroll.approve", () => {
    renderMonth(monthView({}), { canWrite: false, canApprove: false });
    expect(screen.queryByRole("button", { name: "Add Line" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Recalculate" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel line/ })).toBeNull();
  });

  it("hides the approval step from a preparer without payroll.approve", () => {
    renderMonth(monthView({}), { canApprove: false });
    expect(screen.getByRole("button", { name: "Add Line" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("credits a suggested installer and lists the month's credits", async () => {
    const acts = renderMonth(
      monthView({
        credits: [{ id: "c0", projectId: PROJECT, employeeId: ANA, employeeName: "Ana Mid-Month" }],
      }),
      {
        suggestions: [
          {
            projectId: PROJECT,
            number: "PRJ-0007",
            title: "Lift A",
            completedAt: "2026-12-10T10:00:00Z",
            suggested: [{ id: ION, name: "Ion Installer" }],
            creditedIds: [ANA],
          },
        ],
      },
    );
    await userEvent.click(
      screen.getAllByRole("button", { name: "Credit Ion Installer for PRJ-0007" })[0]!,
    );
    expect(acts.credit).toHaveBeenCalledWith({
      month: "2026-12-01",
      projectId: PROJECT,
      employeeId: ION,
    });
    expect(
      screen.getAllByRole("button", { name: "Remove credit of Ana Mid-Month" }).length,
    ).toBeGreaterThan(0);
  });

  it("asks a reason before cancelling a manual line", async () => {
    const acts = renderMonth(monthView({}));
    await userEvent.click(
      screen.getAllByRole("button", { name: "Cancel line for Ion Installer" })[0]!,
    );
    const dialog = screen.getByRole("dialog", { name: "Cancel this line?" });
    await userEvent.type(within(dialog).getByRole("textbox"), "Entered twice");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel Line" }));
    expect(acts.voidLine).toHaveBeenCalledWith({ id: "l2", reason: "Entered twice" });
  });
});

describe("PayrollMonthsScreen", () => {
  beforeEach(cleanup);

  it("lists months with status and offers to open one", () => {
    renderWithIntl(
      <PayrollMonthsScreen
        months={[
          {
            month: "2026-11",
            status: "paid",
            generatedAt: "2026-11-28T09:00:00Z",
            approvedAt: "2026-11-29T09:00:00Z",
            paidAt: "2026-12-02T09:00:00Z",
            reopenCount: 1,
          },
        ]}
        suggested="2026-12"
      />,
    );
    expect(screen.getAllByText("November 2026").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Paid").length).toBeGreaterThan(0);
    expect((screen.getByLabelText(/^Month/) as HTMLInputElement).value).toBe("2026-12");
    expect(screen.getByRole("button", { name: "Open Month" })).toBeTruthy();
  });
});

const employee = (over: Partial<EmployeeView>): EmployeeView => ({
  id: ION,
  version: 2,
  name: "Ion Installer",
  position: "Montator",
  iban: "MD24AG000225100013104168",
  userId: null,
  employedFrom: "2025-01-01",
  employedTo: null,
  archived: false,
  salary: { amountBani: 1_550_000n, from: "2026-12-01" },
  ...over,
});

function renderEmployees(canWrite: boolean, list: EmployeeView[]) {
  renderWithIntl(
    <ToastProvider>
      <PayrollEmployeesScreen
        employees={list}
        includeArchived={false}
        users={[{ id: "0194f1c2-0000-7000-8000-0000000000c1", name: "Ion (login)" }]}
        today="2026-12-13"
        canWrite={canWrite}
        create={vi.fn()}
        update={vi.fn()}
        archive={vi.fn()}
        setSalary={vi.fn()}
      />
    </ToastProvider>,
  );
}

describe("PayrollEmployeesScreen", () => {
  beforeEach(cleanup);

  it("lists employees with grouped IBANs, salary and missing data", () => {
    renderEmployees(false, [
      employee({}),
      employee({ id: ANA, name: "Ana Mid-Month", iban: null, salary: null }),
    ]);
    expect(screen.getAllByText("MD24 AG00 0225 1000 1310 4168").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No IBAN").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No salary").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Show Archived" }).getAttribute("href")).toBe(
      "/payroll/employees?archived=1",
    );
    expect(screen.queryByRole("button", { name: "Add Employee" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  });

  it("offers add, edit, salary and archive with payroll.write, not for archived people", async () => {
    renderEmployees(true, [employee({}), employee({ id: ANA, name: "Old", archived: true })]);
    expect(screen.getAllByRole("button", { name: "Edit Ion Installer" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Edit Old" })).toBeNull();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Set salary for Ion Installer" })[0]!,
    );
    expect(screen.getByRole("dialog", { name: "Salary for Ion Installer" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Add Employee" }));
    const drawer = screen.getByRole("dialog", { name: "Add Employee" });
    expect(within(drawer).getByRole("combobox", { name: /Login/ })).toBeTruthy();
  });

  it("accepts an empty IBAN and no login from the form", () => {
    const parsed = createEmployeeSchema.parse({
      name: "Ana",
      position: "",
      iban: "",
      userId: "",
      employedFrom: "2026-12-16",
      employedTo: null,
    });
    expect(parsed).toMatchObject({ iban: null, userId: null, position: null });
    expect(
      createEmployeeSchema.parse({ ...parsed, iban: "md24 ag00 0225 1000 1310 4168" }).iban,
    ).toBe("MD24AG000225100013104168");
  });

  it("picks the salary in force, else the latest", () => {
    const salaries = [
      { amountBani: 1n, from: "2025-01-01", to: "2026-12-01" },
      { amountBani: 2n, from: "2026-12-01", to: null },
    ];
    expect(currentSalary(salaries, "2026-06-01")?.amountBani).toBe(1n);
    expect(currentSalary(salaries, "2026-12-13")?.amountBani).toBe(2n);
    expect(currentSalary([{ amountBani: 3n, from: "2027-01-01", to: null }], "2026-12-13")).toEqual(
      {
        amountBani: 3n,
        from: "2027-01-01",
      },
    );
    expect(currentSalary([], "2026-12-13")).toBeNull();
  });
});

describe("PayrollSettingsScreen", () => {
  beforeEach(cleanup);

  it("shows the bonus rate history and Set Bonus Rate only with payroll.write", () => {
    renderWithIntl(
      <ToastProvider>
        <PayrollSettingsScreen
          rates={[
            { id: "r1", amountBani: 50_000n, from: "2026-01-01", to: "2026-12-01" },
            { id: "r2", amountBani: 60_000n, from: "2026-12-01", to: null },
          ]}
          today="2026-12-13"
          canWrite={false}
          setRate={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByText("Current").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Past").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Set Bonus Rate" })).toBeNull();
  });
});
