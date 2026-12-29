import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "../../../tests/utils/render";
import { ShellProvider } from "../layout/shell-context";
import { DataTable, type SortableColumn } from "./data-table/data-table";
import { defineTableState, parseTableState } from "./data-table/state/table-state";
import { SortTh, useRowSort } from "./sort-header";

type Row = { name: string; fee: number | null };
const rows: Row[] = [
  { name: "B", fee: 5 },
  { name: "C", fee: null },
  { name: "A", fee: 9 },
];
const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[0]!.textContent);

function Plain() {
  const { rows: sorted, by } = useRowSort(rows, { name: (r) => r.name, fee: (r) => r.fee });
  return (
    <table>
      <thead>
        <tr>
          <SortTh {...by("name")}>Name</SortTh>
          <SortTh {...by("fee")} align="end">
            Fee
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => (
          <tr key={r.name}>
            <td>{r.name}</td>
            <td>{r.fee}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const def = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [2],
  defaultPageSize: 2,
});
const columns: SortableColumn<Row>[] = [
  { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
  { id: "fee", header: "Fee", cell: (r) => r.fee, sortValue: (r) => r.fee },
];

function Listed() {
  const [state, setState] = useState(parseTableState(new URLSearchParams(), def));
  return (
    <ShellProvider
      initialPrefs={{ v: 1, sidebarCollapsed: false, density: "compact" }}
      permissions={[]}
    >
      <DataTable
        tableId="t"
        label="T"
        columns={columns}
        rows={rows}
        getRowId={(r) => r.name}
        state={state}
        onStateChange={setState}
        status="ready"
      />
    </ShellProvider>
  );
}

describe("sorting by a heading", () => {
  it("goes up, down and back to the list's own order in a plain table", async () => {
    renderWithIntl(<Plain />);
    const fee = screen.getByRole("button", { name: "Fee" });
    await userEvent.click(fee);
    expect(names()).toEqual(["B", "A", "C"]);
    expect(screen.getByRole("columnheader", { name: "Fee" })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    await userEvent.click(fee);
    expect(names()).toEqual(["A", "B", "C"]);
    await userEvent.click(fee);
    expect(names()).toEqual(["B", "C", "A"]);
  });

  it("DataTable sorts all rows it was given, not only the page", async () => {
    renderWithIntl(<Listed />);
    expect(names()).toEqual(["B", "C"]);
    await userEvent.click(screen.getByRole("button", { name: /^Name/ }));
    expect(names()).toEqual(["A", "B"]);
  });
});
