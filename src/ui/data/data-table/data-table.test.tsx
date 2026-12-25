import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../../../../tests/utils/render";
import { ShellProvider } from "../../layout/shell-context";
import { FilterBar } from "../filter-bar";
import { DataTable, type DataTableColumn } from "./data-table";
import { defineTableState, parseTableState, type TableState } from "./state/table-state";

type Row = { id: string; name: string; city: string; fee: number };
const rows: Row[] = [
  { id: "1", name: "Apă Termo SRL", city: "Chișinău", fee: 1200 },
  { id: "2", name: "Bloc Nord ASC", city: "Bălți", fee: 800 },
];
const columns: DataTableColumn<Row>[] = [
  {
    id: "name",
    header: "Name",
    cell: (r) => r.name,
    sortable: true,
    card: "title",
    hideable: false,
  },
  { id: "city", header: "City", cell: (r) => r.city, card: "subtitle" },
  { id: "fee", header: "Fee", cell: (r) => String(r.fee), sortable: true, align: "end" },
];
const def = defineTableState({
  sortable: ["name", "fee"],
  defaultSort: [{ id: "name", desc: false }],
  filters: { city: "multi" },
  pageSizes: [25],
  defaultPageSize: 25,
});

function Harness({
  status = "ready",
  onState,
  items = rows,
  permissions = ["register.client.write"],
}: {
  status?: "ready" | "loading" | "error";
  onState?: (s: TableState) => void;
  items?: Row[];
  permissions?: string[];
}) {
  const [state, setState] = useState(parseTableState(new URLSearchParams(), def));
  const change = (s: TableState) => {
    setState(s);
    onState?.(s);
  };
  return (
    <ShellProvider
      initialPrefs={{ v: 1, sidebarCollapsed: false, density: "compact" }}
      permissions={permissions}
    >
      <DataTable
        tableId="test"
        label="Clients"
        columns={columns}
        page={{ items, nextCursor: "next-1" }}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={change}
        status={status}
        onRetry={() => onState?.(state)}
        rowHref={(r) => `/clients/${r.id}`}
        rowTone={(r) => (r.fee < 1000 ? "warning" : undefined)}
        bulkActions={[
          { id: "export", label: "Export", onRun: vi.fn() },
          {
            id: "archive",
            label: "Archive",
            permission: "register.client.write",
            tone: "danger",
            onRun: vi.fn(),
          },
          { id: "secret", label: "Secret", permission: "admin.only", onRun: vi.fn() },
        ]}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={change}
            searchPlaceholder="Search clients"
            filters={[
              {
                id: "city",
                label: "City",
                kind: "multi",
                options: [
                  { value: "chisinau", label: "Chișinău" },
                  { value: "balti", label: "Bălți" },
                ],
              },
            ]}
          />
        }
      />
    </ShellProvider>
  );
}

describe("DataTable", () => {
  beforeEach(() => window.localStorage.clear());

  it("renders an accessible table with links and aria-sort", () => {
    renderWithIntl(<Harness />);
    const table = screen.getByRole("table", { name: "Clients" });
    expect(within(table).getByRole("link", { name: "Apă Termo SRL" })).toHaveAttribute(
      "href",
      "/clients/1",
    );
    expect(within(table).getByRole("columnheader", { name: /Name/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(within(table).getByRole("columnheader", { name: /Fee/ })).toHaveAttribute(
      "aria-sort",
      "none",
    );
  });

  it("marks a toned row with a start bar in the table and on the phone card", () => {
    renderWithIntl(<Harness />);
    const table = screen.getByRole("table", { name: "Clients" });
    const [, first, second] = within(table).getAllByRole("row");
    expect(first!.querySelector("[data-row-tone]")).toBeNull();
    expect(second!.querySelector("[data-row-tone]")).toHaveAttribute("data-row-tone", "warning");
    const cards = within(screen.getByRole("list", { name: "Clients" })).getAllByRole("listitem");
    expect(cards.map((c) => c.getAttribute("data-row-tone"))).toEqual([null, "warning"]);
  });

  it("makes the whole row the link, with the blue hover, without an overlay over the page", async () => {
    const user = userEvent.setup();
    const clicks: string[] = [];
    renderWithIntl(<Harness />);
    const table = screen.getByRole("table", { name: "Clients" });
    const link = within(table).getByRole("link", { name: "Apă Termo SRL" });
    link.addEventListener("click", (e) => {
      e.preventDefault();
      clicks.push(link.getAttribute("href")!);
    });
    // One real link per row (no extra tab stops) and no ::after overlay:
    // Safari ignores position: relative on <tr>, so it would cover the page.
    expect(link).toHaveAttribute("data-row-link");
    expect(link.className).not.toContain("after:absolute");
    const tr = link.closest("tr")!;
    expect(tr.className).toContain("hover:bg-primary-subtle");
    expect(within(tr).getAllByRole("link")).toHaveLength(1);

    // A click anywhere in the row follows the link once...
    await user.click(within(tr).getAllByRole("cell").at(-1)!);
    expect(clicks).toEqual(["/clients/1"]);
    // ...but a control in the row keeps its own click.
    await user.click(within(tr).getByRole("checkbox", { name: "Select row" }));
    expect(clicks).toHaveLength(1);
  });

  it("cycles sorting and resets the cursor; shift-click adds a column", async () => {
    const onState = vi.fn();
    renderWithIntl(<Harness onState={onState} />);
    await userEvent.click(screen.getByRole("button", { name: /Fee/ }));
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: [{ id: "fee", desc: false }], cursor: null }),
    );
    const user = userEvent.setup();
    await user.keyboard("{Shift>}");
    await user.click(screen.getByRole("button", { name: /Name/ }));
    await user.keyboard("{/Shift}");
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sort: [
          { id: "fee", desc: false },
          { id: "name", desc: false },
        ],
      }),
    );
  });

  it("pages forward with the cursor", async () => {
    const onState = vi.fn();
    renderWithIntl(<Harness onState={onState} />);
    expect(screen.getByRole("button", { name: "First page" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "next-1" }));
  });

  it("selects rows and shows only permitted bulk actions", async () => {
    renderWithIntl(<Harness />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all rows" }));
    const bar = screen.getByRole("region", { name: "Actions for selected rows" });
    expect(bar).toHaveTextContent("2 selected");
    expect(within(bar).getByRole("button", { name: "Archive" })).toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "Secret" })).not.toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Clear selection" }));
    expect(
      screen.queryByRole("region", { name: "Actions for selected rows" }),
    ).not.toBeInTheDocument();
  });

  it("clears the selection when the page, sort or filters change", async () => {
    renderWithIntl(<Harness />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all rows" }));
    expect(screen.getByRole("region", { name: "Actions for selected rows" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.queryByRole("region", { name: "Actions for selected rows" }),
    ).not.toBeInTheDocument();
  });

  it("hides a column and remembers it in localStorage", async () => {
    renderWithIntl(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: "City" }));
    expect(
      within(screen.getByRole("table")).queryByRole("columnheader", { name: "City" }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem("table:test:v1")).toContain('"hiddenColumns":["city"]');
  });

  it("shows loading, error and empty states", () => {
    const { rerender } = renderWithIntl(<Harness status="loading" />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    rerender(<Harness status="error" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    rerender(<Harness items={[]} />);
    expect(screen.getByText("Nothing to show")).toBeInTheDocument();
  });
});

describe("FilterBar", () => {
  /** State that arrives late, like the URL after a router transition. */
  function SlowUrlHarness({ delay = 500 }: { delay?: number }) {
    const [state, setState] = useState(parseTableState(new URLSearchParams(), def));
    const change = (s: TableState) => {
      setTimeout(() => setState(s), delay);
    };
    return (
      <>
        <FilterBar state={state} onStateChange={change} searchPlaceholder="Search" filters={[]} />
        <button type="button" onClick={() => setState(parseTableState(new URLSearchParams(), def))}>
          Outside reset
        </button>
        <output aria-label="query">{state.q}</output>
      </>
    );
  }

  it("keeps letters typed while an earlier search is still loading", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithIntl(<SlowUrlHarness delay={2000} />);
    const box = screen.getByRole("searchbox", { name: "Search" });
    const query = () => screen.getByRole("status", { name: "query" });
    await user.type(box, "apa");
    await act(() => vi.advanceTimersByTimeAsync(350)); // "apa" sent, slow to load
    await user.type(box, "r"); // "apar" is sent 300 ms later, also slow
    await act(() => vi.advanceTimersByTimeAsync(2100)); // "apa" arrives first
    expect(query()).toHaveTextContent("apa");
    expect(box).toHaveValue("apar");
    await act(() => vi.advanceTimersByTimeAsync(2000)); // then "apar"
    expect(query()).toHaveTextContent("apar");
    expect(box).toHaveValue("apar");
    vi.useRealTimers();
  });

  it("adopts a query changed from outside, such as a reset", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithIntl(<SlowUrlHarness delay={0} />);
    const box = screen.getByRole("searchbox", { name: "Search" });
    await user.type(box, "lift");
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(box).toHaveValue("lift");
    await user.click(screen.getByRole("button", { name: "Outside reset" }));
    expect(box).toHaveValue("");
    vi.useRealTimers();
  });

  it("debounces search into state and shows removable chips", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onState = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithIntl(<Harness onState={onState} />);
    await user.type(screen.getByRole("searchbox", { name: "Search clients" }), "apa");
    expect(onState).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(350));
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ q: "apa", cursor: null }));

    await user.click(screen.getAllByRole("button", { name: "City" })[0]!);
    await user.click(await screen.findByRole("checkbox", { name: "Bălți" }));
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({ filters: { city: ["balti"] } }),
    );
    const chips = screen.getByRole("list", { name: "Active filters" });
    expect(chips).toHaveTextContent("City:Bălți");
    await user.click(within(chips).getByRole("button", { name: "Remove filter City" }));
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {} }));
    vi.useRealTimers();
  });
});
