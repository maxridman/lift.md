import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "../../../../tests/utils/render";
import type { NewBuilding } from "../act-edits";
import { AddElevatorDialog } from "./act-edits-dialogs";

vi.mock("@/i18n/navigation", async () =>
  (await import("../../../../tests/utils/navigation-mock")).navigationMockFactory(),
);

const onAct = { id: "b1", address: "str. Veche 1, Chișinău" };
const elsewhere = { id: "b2", address: "str. Veche 2, Chișinău" };

function open(typed: NewBuilding[] = []) {
  const onAdd = vi.fn();
  const findBuildings = vi.fn().mockResolvedValue({ ok: true, data: [onAct, elsewhere] });
  renderWithIntl(
    <AddElevatorDialog
      client="Alpha SRL"
      clientId="c1"
      month="2026-12"
      buildings={[onAct]}
      typed={typed}
      find={vi.fn()}
      findBuildings={findBuildings}
      onClose={vi.fn()}
      onAdd={onAdd}
    />,
  );
  return { onAdd, findBuildings, user: userEvent.setup() };
}

describe("adding a new elevator to an act (ADR-114)", () => {
  it("takes the address and type of a building the register lacks", async () => {
    const { onAdd, user } = open();
    await user.click(screen.getByRole("tab", { name: "New elevator" }));
    await user.click(screen.getByRole("combobox", { name: /^Building/ }));
    await user.click(await screen.findByRole("option", { name: "New building" }));
    await user.type(screen.getByLabelText(/^Price a month/), "900");
    // Without an address there is no building to put it in.
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Address/)).toBeInvalid();
    await user.type(screen.getByLabelText(/^Address/), "str. Nouă 7");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "unit_add",
        elevatorId: null,
        newElevator: expect.objectContaining({
          buildingId: null,
          newBuilding: { type: "residential", addressLine: "str. Nouă 7", locality: "Chișinău" },
        }),
      }),
    );
  });

  it("offers all of the client's buildings and those typed before", async () => {
    const { findBuildings, user } = open([
      { type: "commercial", addressLine: "str. Nouă 7", locality: "Chișinău" },
      { type: "commercial", addressLine: "Str. Noua, 7", locality: "Chisinau" },
    ]);
    await waitFor(() => expect(findBuildings).toHaveBeenCalledWith({ clientId: "c1" }));
    await user.click(screen.getByRole("tab", { name: "New elevator" }));
    await user.click(screen.getByRole("combobox", { name: /^Building/ }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
      "New building",
      "str. Nouă 7, Chișinău",
      onAct.address,
      elsewhere.address,
    ]);
  });
});
