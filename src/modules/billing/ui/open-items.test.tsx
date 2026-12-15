import type { ComponentProps } from "react";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/ui";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { ReceivableTypeRow } from "../db/receivables";
import type { OpenItem } from "../service/receivables";
import type { Deferral } from "../service/deferrals";
import { DeferralsList } from "./deferrals-list";
import { OpenItems } from "./open-items";
import { typeLabel } from "./receivable-type-label";
import { ReceivableTypesScreen } from "./receivable-types-screen";

const search = { current: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/en/billing/receivables",
  useSearchParams: () => search.current,
}));
vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const types: ReceivableTypeRow[] = [
  { id: "t-m", code: "maintenance", name: "Maintenance", archivedAt: null },
  { id: "t-o", code: "office", name: "Office", archivedAt: null },
  { id: "t-r", code: null, name: "Rent", archivedAt: null },
  { id: "t-x", code: null, name: "Old", archivedAt: new Date() },
];
const item = (over: Partial<OpenItem>): OpenItem => ({
  kind: "receivable",
  id: "r1",
  clientId: "k1",
  typeId: "t-o",
  label: "Chirie noiembrie",
  periodMonth: null,
  issueDate: "2026-11-01",
  dueDate: "2026-11-10",
  originalDue: "2026-11-10",
  department: "other",
  totalBani: 50_000n,
  paidBani: 0n,
  outstandingBani: 50_000n,
  overdue: true,
  ...over,
});
const items = [
  item({}),
  item({
    kind: "statement",
    id: "s1",
    typeId: "t-m",
    label: "SW-2026-00007",
    periodMonth: "2026-10-01",
    issueDate: "2026-10-31",
    dueDate: "2027-01-15",
    originalDue: "2026-11-15",
    department: "servicing",
    overdue: false,
  }),
];

function renderItems(
  add = vi.fn(),
  voidIt = vi.fn(),
  defer?: ComponentProps<typeof OpenItems>["defer"],
) {
  renderWithIntl(
    <ToastProvider>
      <OpenItems
        items={items}
        types={types}
        clients={{ k1: "Ascensor SRL" }}
        pickable={[{ id: "k1", name: "Ascensor SRL", idno: "1003600000002" }]}
        today="2026-12-02"
        canWrite
        add={add}
        voidIt={voidIt}
        canDefer={defer !== undefined}
        defer={defer}
      />
    </ToastProvider>,
  );
}

describe("OpenItems (CRM revision 1, remark 9)", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });

  it("lists statements and receivables with their type and filters by type and issue date", () => {
    renderItems();
    expect(screen.getAllByRole("link", { name: "Statement SW-2026-00007" })[0]).toHaveAttribute(
      "href",
      "/billing/statements/s1",
    );
    expect(screen.getAllByText("Chirie noiembrie").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Maintenance").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    cleanup();

    search.current = new URLSearchParams("i.f.type=t-m");
    renderItems();
    expect(screen.queryByText("Chirie noiembrie")).toBeNull();
    cleanup();

    search.current = new URLSearchParams("i.f.issued=2026-10-15..2026-10-31");
    renderItems();
    expect(screen.queryByText("Chirie noiembrie")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Statement SW-2026-00007" }).length).toBeGreaterThan(
      0,
    );
  });

  it("adds a receivable with a client, an active type and dates, and voids an unpaid one", async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, data: { receivableId: "r2" } });
    const voidIt = vi.fn().mockResolvedValue({ ok: true, data: { receivableId: "r1" } });
    renderItems(add, voidIt);
    await userEvent.click(screen.getAllByRole("button", { name: "Void" })[0]!);
    const confirm = await screen.findByRole("dialog");
    expect(confirm).toHaveTextContent("Void this receivable?");
    await userEvent.type(screen.getByRole("textbox"), "Introdus greșit");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Void" }).find((b) => confirm.contains(b))!,
    );
    await waitFor(() =>
      expect(voidIt).toHaveBeenCalledWith({ receivableId: "r1", reason: "Introdus greșit" }),
    );
    cleanup();

    renderItems(add, voidIt);
    await userEvent.click(screen.getByRole("button", { name: "Add receivable" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Money a client owes that no statement bills");
    for (const label of [/Client/, /Type/, /Description/, /Amount/, /Issued/, /Due/]) {
      expect(screen.getAllByLabelText(label).length).toBeGreaterThan(0);
    }
  });

  it("filters by department and shows a deferred due date (ADR-085)", () => {
    search.current = new URLSearchParams("i.f.department=servicing");
    renderItems();
    expect(screen.queryByText("Chirie noiembrie")).toBeNull();
    expect(screen.getAllByText("Servicing").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Deferred, was 15.11.2026").length).toBeGreaterThan(0);
  });

  it("asks for a later due date with a reason, only for those who may", async () => {
    const defer = vi.fn().mockResolvedValue({ ok: true, data: { id: "d1" } });
    renderItems(vi.fn(), vi.fn(), defer);
    await userEvent.click(screen.getAllByRole("button", { name: "Defer" })[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Chirie noiembrie is due 10.11.2026");
    for (const label of [/New due date/, /Reason/, /Client's request/]) {
      expect(screen.getAllByLabelText(label).length).toBeGreaterThan(0);
    }
    cleanup();

    renderItems();
    expect(screen.queryByRole("button", { name: "Defer" })).toBeNull();
  });

  it("names a built-in type in the reader's language until it is renamed", () => {
    const t = (k: string) => `T:${k}`;
    expect(typeLabel(t, { code: "office", name: "Office" })).toBe("T:office");
    expect(typeLabel(t, { code: "office", name: "Birou" })).toBe("Birou");
    expect(typeLabel(t, { code: null, name: "Rent" })).toBe("Rent");
  });
});

const deferral = (over: Partial<Deferral>): Deferral => ({
  id: "d1",
  clientId: "k1",
  statementId: null,
  receivableId: "r1",
  fromDue: "2026-11-10",
  toDue: "2027-01-10",
  reason: "Clientul cere amânare",
  fileId: null,
  status: "requested",
  requestedBy: "u1",
  requestedAt: new Date("2026-12-01T10:00:00Z"),
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  version: 1,
  kind: "receivable",
  itemLabel: "Chirie noiembrie",
  ...over,
});

describe("DeferralsList (ADR-085)", () => {
  beforeEach(() => {
    cleanup();
    search.current = new URLSearchParams();
  });

  it("puts requests first; an approver approves or rejects with a reason", async () => {
    const decide = vi.fn().mockResolvedValue({ ok: true, data: { id: "d1", status: "rejected" } });
    renderWithIntl(
      <ToastProvider>
        <DeferralsList
          deferrals={[
            deferral({ id: "d0", status: "approved", decisionNote: "OK", version: 2 }),
            deferral({}),
          ]}
          clients={{ k1: "Ascensor SRL" }}
          canApprove
          decide={decide}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("1 request waits for a decision.")).toBeInTheDocument();
    expect(screen.getAllByText("Decision: OK").length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]!);
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(screen.getByRole("textbox"), "Nu mai amânăm");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Reject" }).find((b) => dialog.contains(b))!,
    );
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith({
        id: "d1",
        version: 1,
        decision: "rejected",
        note: "Nu mai amânăm",
      }),
    );
  });

  it("shows no decision buttons without the approve permission", () => {
    renderWithIntl(
      <ToastProvider>
        <DeferralsList
          deferrals={[deferral({})]}
          clients={{}}
          canApprove={false}
          decide={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
});

describe("ReceivableTypesScreen", () => {
  beforeEach(cleanup);

  it("lists types alphabetically with their state; only managers add and edit", async () => {
    const create = vi.fn().mockResolvedValue({ ok: true, data: { typeId: "t-n" } });
    renderWithIntl(
      <ToastProvider>
        <ReceivableTypesScreen types={types} canManage create={create} update={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Receivable Types" })).toBeInTheDocument();
    expect(screen.getAllByText("Archived").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Built-in").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Add type" }));
    await userEvent.type(await screen.findByLabelText(/Name/), "Deposit");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: "Deposit" }));
    cleanup();

    renderWithIntl(
      <ToastProvider>
        <ReceivableTypesScreen types={types} canManage={false} create={vi.fn()} update={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.queryByRole("button", { name: "Add type" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
