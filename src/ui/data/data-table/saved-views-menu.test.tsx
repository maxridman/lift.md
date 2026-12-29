import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SavedView } from "@/platform/prefs";
import { renderWithIntl } from "../../../../tests/utils/render";
import { PreferencesProvider, type PreferencesSync } from "../../layout/preferences-context";
import { ShellProvider } from "../../layout/shell-context";
import { ToastProvider } from "../../primitives/toast";
import { DataTable, type DataTableColumn } from "./data-table";
import { defineTableState, parseTableState, type TableState } from "./state/table-state";

type Row = { id: string; name: string; city: string };
const columns: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", cell: (r) => r.name, card: "title", hideable: false },
  { id: "city", header: "City", cell: (r) => r.city },
];
const def = defineTableState({
  sortable: ["name"],
  defaultSort: [{ id: "name", desc: false }],
  filters: { city: "multi" },
  pageSizes: [25],
  defaultPageSize: 25,
});
const north: SavedView = {
  v: 1,
  name: "North",
  state: { q: "bloc", sort: [{ id: "name", desc: true }], filters: { city: ["balti"] } },
  hiddenColumns: ["city"],
};

function setup(views: SavedView[] = [], overrides: Partial<PreferencesSync> = {}) {
  const sync: PreferencesSync = {
    initial: { theme: null, tables: {}, views: { clients: views } },
    save: vi.fn(),
    saveView: vi.fn(async () => ({ ok: true as const })),
    deleteView: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  };
  const states: TableState[] = [];
  function Harness() {
    const [state, setState] = useState(parseTableState(new URLSearchParams(), def));
    return (
      <PreferencesProvider sync={sync}>
        <ShellProvider
          initialPrefs={{ v: 1, sidebarCollapsed: false, density: "compact" }}
          permissions={[]}
        >
          <ToastProvider>
            <DataTable
              tableId="clients"
              label="Clients"
              columns={columns}
              page={{ items: [{ id: "1", name: "Bloc Nord", city: "Bălți" }], nextCursor: null }}
              getRowId={(r) => r.id}
              state={state}
              onStateChange={(s) => {
                states.push(s);
                setState(s);
              }}
              status="ready"
            />
          </ToastProvider>
        </ShellProvider>
      </PreferencesProvider>
    );
  }
  renderWithIntl(<Harness />);
  return { sync, states };
}

describe("saved views", () => {
  it("goes back to the default view and marks the one in use", async () => {
    const { states, sync } = setup([north]);
    await userEvent.click(screen.getByRole("button", { name: "Views" }));
    expect(await screen.findByRole("menuitem", { name: /^Default.+/ })).toBeVisible();
    await userEvent.click(screen.getByRole("menuitem", { name: "North" }));
    await userEvent.click(screen.getByRole("button", { name: "North" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Default" }));
    expect(states.at(-1)).toMatchObject({
      q: "",
      sort: [{ id: "name", desc: false }],
      filters: {},
      cursor: null,
    });
    expect(sync.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "table", tableId: "clients" }),
    );
    expect(screen.getByRole("columnheader", { name: /City/ })).toBeVisible();
  });

  it("applies a saved view: search, sort, filters and hidden columns", async () => {
    const { states, sync } = setup([north]);
    await userEvent.click(screen.getByRole("button", { name: "Views" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "North" }));
    expect(states.at(-1)).toMatchObject({ ...north.state, cursor: null });
    expect(sync.save).toHaveBeenCalledWith({
      kind: "table",
      tableId: "clients",
      prefs: { v: 1, hiddenColumns: ["city"] },
    });
    expect(screen.queryByRole("columnheader", { name: "City" })).toBeNull();
    // The trigger names the view that matches what is on screen.
    expect(screen.getByRole("button", { name: "North" })).toBeTruthy();
  });

  it("saves the current view under a name and lists it", async () => {
    const { sync } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Views" }));
    expect(await screen.findByRole("menuitem", { name: "No saved views yet" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("menuitem", { name: "Save current view…" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findAllByText("Enter a name.")).length).toBeGreaterThan(0);
    await userEvent.type(screen.getByLabelText(/Name/), "  Everything ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(sync.saveView).toHaveBeenCalledWith("clients", {
      v: 1,
      name: "Everything",
      state: { q: "", sort: [{ id: "name", desc: false }], filters: {} },
      hiddenColumns: [],
    });
    expect((await screen.findAllByText("View “Everything” saved")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Everything" })).toBeTruthy();
  });

  it("says so when the view limit is reached, and deletes the active view", async () => {
    const { sync } = setup([north], {
      saveView: vi.fn(async () => ({ ok: false as const, code: "too_many_views" })),
    });
    await userEvent.click(screen.getByRole("button", { name: "Views" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Save current view…" }));
    await userEvent.type(screen.getByLabelText(/Name/), "Another");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      (await screen.findAllByText("You have 20 views on this table. Delete one first.")).length,
    ).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await userEvent.click(screen.getByRole("button", { name: "Views" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "North" }));
    await userEvent.click(screen.getByRole("button", { name: "North" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete view “North”" }));
    expect(sync.deleteView).toHaveBeenCalledWith("clients", "North");
    expect((await screen.findAllByText("View “North” deleted")).length).toBeGreaterThan(0);
  });

  it("is not shown without server-backed preferences", async () => {
    renderWithIntl(
      <ShellProvider
        initialPrefs={{ v: 1, sidebarCollapsed: false, density: "compact" }}
        permissions={[]}
      >
        <DataTable
          tableId="clients"
          label="Clients"
          columns={columns}
          page={{ items: [], nextCursor: null }}
          getRowId={(r) => r.id}
          state={parseTableState(new URLSearchParams(), def)}
          onStateChange={() => undefined}
          status="ready"
        />
      </ShellProvider>,
    );
    expect(screen.queryByRole("button", { name: "Views" })).toBeNull();
  });
});
